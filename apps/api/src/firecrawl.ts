import { createHash } from 'node:crypto';
import { chat, type ChatMessage, type ChatOptions, type SearchKbHit } from '@veria/agents';
import { z } from 'zod';

const OFFICIAL_DOMAINS = [
  'bcn.cl',
  'camara.cl',
  'senado.cl',
  'gob.cl',
  'diariooficial.interior.gob.cl',
  'servel.cl',
];
const TIMEOUT_MS = 8_000;
const SEARCH_LIMIT = 6;
const PAGE_LIMIT = 2;
const PAGE_CHARS = 24_000;

const searchSchema = z.object({
  success: z.literal(true),
  data: z.object({
    web: z.array(z.object({ url: z.string(), title: z.string().optional() })).default([]),
  }),
});
const scrapeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    markdown: z.string(),
    metadata: z
      .object({
        sourceURL: z.string().optional(),
        url: z.string().optional(),
        title: z.string().optional(),
        statusCode: z.number().optional(),
        publishedTime: z.string().optional(),
        'article:published_time': z.string().optional(),
      })
      .default({}),
  }),
});

const planSchema = z.object({
  objective: z.string().trim().min(8).max(400),
  query: z.string().trim().min(3).max(420),
});

const extractSchema = z.object({
  relevant: z.boolean(),
  excerpt: z.string().trim().min(1).max(1800).nullable(),
});

const planOptions: ChatOptions = { model: 'fast', maxTokens: 1024, temperature: 0 };
const extractOptions: ChatOptions = { model: 'fast', maxTokens: 2048, temperature: 0 };

const planPrompt = `Sos el planificador de una investigación web para fact-checking en Chile.
Te dan una oración (a menudo en primera persona) y opcionalmente el nombre de quien habla.
Definí:
1) objective: qué hecho concreto hay que comprobar (no si la persona acaba de decir la frase).
2) query: consulta corta para buscar páginas que contengan ese hecho (nombre + conceptos clave: cónyuge, ley, cifra, cargo, etc.).
Si pastSpeech es true, el hecho es un dicho/publicación previa; si no, es un hecho externo o biográfico.
Devuelve solo JSON {"objective":"...","query":"..."}.`;

const extractPrompt = `Sos un analista de evidencia web para fact-checking.
Te pasan un objetivo de investigación, la afirmación original y el texto scrappeado de una página (puede incluir infoboxes, tablas y biografías).
Extraé SOLO lo de la página que aporta al objetivo. No inventes. No evalúes si alguien pronunció la frase: evaluá el hecho del objetivo.
Incluí filas de infobox (Cónyuge, fechas, cargos, cifras) cuando apliquen.
Devuelve solo JSON {"relevant": true, "excerpt": "..."} (extracto fiel ≤ 1200 caracteres) o {"relevant": false, "excerpt": null}.`;

export type WebClaim = {
  sentence: string;
  speakerName?: string;
  pastSpeech: boolean;
};

export type WebInvestigationPlan = {
  objective: string;
  query: string;
};

export type PageEvidenceExtract = (input: {
  objective: string;
  claimText: string;
  pageTitle: string;
  markdown: string;
}) => Promise<string | null>;

export type PlanWebInvestigation = (claim: WebClaim) => Promise<WebInvestigationPlan>;

function matchesDomain(host: string, domain: string) {
  return host === domain || host.endsWith(`.${domain}`);
}

function publicUrl(raw: string) {
  if (!URL.canParse(raw)) return null;
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
  if (!url.hostname.includes('.')) return null;
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  return url;
}

function provenance(url: URL): Pick<SearchKbHit, 'kind' | 'authorityTier'> {
  if (
    matchesDomain(url.hostname, 'bcn.cl') ||
    matchesDomain(url.hostname, 'diariooficial.interior.gob.cl') ||
    /\/leychile(?:\/|$)/i.test(url.pathname) ||
    url.searchParams.has('idNorma')
  ) {
    return { kind: 'law', authorityTier: 5 };
  }
  if (matchesDomain(url.hostname, 'camara.cl') || matchesDomain(url.hostname, 'senado.cl')) {
    return { kind: 'chamber_session', authorityTier: 4 };
  }
  if (OFFICIAL_DOMAINS.some((domain) => matchesDomain(url.hostname, domain))) {
    return { kind: 'ministry_doc', authorityTier: 4 };
  }
  return { kind: 'news', authorityTier: 2 };
}

function parseJsonObject(raw: string): unknown {
  const cleaned = raw.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end < start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** Heuristic query only if the planner LLM fails. */
export function factualWebQuery(claim: WebClaim): string {
  let topic = claim.sentence.trim();
  if (claim.pastSpeech) {
    topic = topic.replace(
      /^.{0,130}?\b(?:dije|dicho|publiqu[eé]|publicado|tuite[eé]|tuiteado)\b\s*(?:que\s+)?/iu,
      '',
    );
  } else {
    topic = topic
      .replace(/\ben esta vida\b/gi, ' ')
      .replace(/\b(?:yo|me|mi|mis|mí)\b/gi, ' ')
      .replace(/\b(?:nunca|jam[aá]s|siempre)\b/gi, ' ')
      .replace(/\b(?:no\s+)?he\s+(?:estado|sido|hecho|tenido)\b/gi, ' ')
      .replace(/\bhe\s+/gi, ' ')
      .replace(/\b(?:estoy|estuve|era|fui|soy)\b/gi, ' ');
  }
  return [claim.speakerName, topic]
    .filter(Boolean)
    .join(' ')
    .replace(/[^\p{L}\p{N}\s%-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 420);
}

function fallbackPlan(claim: WebClaim): WebInvestigationPlan {
  const query = factualWebQuery(claim);
  const who = claim.speakerName ? ` de ${claim.speakerName}` : '';
  return {
    objective: claim.pastSpeech
      ? `Comprobar si existe un dicho o publicación previa${who} sobre: ${claim.sentence}`
      : `Comprobar el hecho afirmado${who}: ${claim.sentence}`,
    query: query || claim.sentence.slice(0, 420),
  };
}

/** LLM: define investigation objective + search query from the spoken/chat claim. */
export async function planWebInvestigation(
  claim: WebClaim,
  runChat: (messages: ChatMessage[], options?: ChatOptions) => Promise<string> = chat,
): Promise<WebInvestigationPlan> {
  try {
    const raw = await runChat(
      [
        { role: 'system', content: planPrompt },
        {
          role: 'user',
          content: JSON.stringify({
            sentence: claim.sentence,
            speakerName: claim.speakerName ?? null,
            pastSpeech: claim.pastSpeech,
          }),
        },
      ],
      planOptions,
    );
    const parsed = planSchema.safeParse(parseJsonObject(raw));
    if (!parsed.success) return fallbackPlan(claim);
    return {
      objective: parsed.data.objective,
      query: parsed.data.query.replace(/\s+/g, ' ').trim().slice(0, 420),
    };
  } catch {
    return fallbackPlan(claim);
  }
}

/** LLM: read a Firecrawl page and pull evidence for the investigation objective. */
export async function extractEvidenceFromPage(
  input: { objective: string; claimText: string; pageTitle: string; markdown: string },
  runChat: (messages: ChatMessage[], options?: ChatOptions) => Promise<string> = chat,
): Promise<string | null> {
  const page = input.markdown.slice(0, PAGE_CHARS).replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1');
  if (page.trim().length < 40) return null;
  const raw = await runChat(
    [
      { role: 'system', content: extractPrompt },
      {
        role: 'user',
        content: JSON.stringify({
          objective: input.objective,
          claim: input.claimText,
          title: input.pageTitle,
          page,
        }),
      },
    ],
    extractOptions,
  );
  const parsed = extractSchema.safeParse(parseJsonObject(raw));
  if (!parsed.success || !parsed.data.relevant || !parsed.data.excerpt) return null;
  return parsed.data.excerpt.slice(0, 1600);
}

/**
 * Full Firecrawl pipeline used by Voz and chat:
 * 1) LLM plans objective + query
 * 2) Firecrawl search + scrape
 * 3) LLM extracts evidence for that objective
 */
export async function searchOfficialEvidence(
  apiKey: string,
  claim: WebClaim,
  request: typeof fetch = fetch,
  extract: PageEvidenceExtract = extractEvidenceFromPage,
  plan: PlanWebInvestigation = planWebInvestigation,
): Promise<SearchKbHit[]> {
  const investigation = await plan(claim);
  if (!investigation.query) return [];
  const claimText = [claim.speakerName, claim.sentence].filter(Boolean).join(' — ');
  const signal = AbortSignal.timeout(TIMEOUT_MS);

  async function post(endpoint: 'search' | 'scrape', body: object): Promise<unknown> {
    const response = await request(`https://api.firecrawl.dev/v2/${endpoint}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      redirect: 'error',
      signal,
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`Firecrawl ${endpoint}: HTTP ${response.status}`);
    return response.json();
  }

  const results = searchSchema.parse(
    await post('search', {
      query: investigation.query,
      sources: ['web'],
      limit: SEARCH_LIMIT,
      timeout: TIMEOUT_MS,
    }),
  );
  const candidates = new Map<string, { url: URL; title?: string }>();
  for (const result of results.data.web) {
    const url = publicUrl(result.url);
    if (url && !candidates.has(url.href)) candidates.set(url.href, { url, title: result.title });
    if (candidates.size >= PAGE_LIMIT) break;
  }

  const pages = await Promise.allSettled(
    [...candidates.values()].map(async ({ url, title }) => {
      const { data } = scrapeSchema.parse(
        await post('scrape', {
          url: url.href,
          formats: ['markdown'],
          onlyMainContent: true,
          timeout: TIMEOUT_MS,
        }),
      );
      if (data.metadata.statusCode && data.metadata.statusCode >= 400) return null;
      if (data.metadata.sourceURL && !publicUrl(data.metadata.sourceURL)) return null;
      const finalUrl = publicUrl(data.metadata.url ?? data.metadata.sourceURL ?? url.href);
      if (!finalUrl) return null;
      const pageTitle = (data.metadata.title?.trim() || title?.trim() || finalUrl.hostname).slice(0, 300);
      const content = await extract({
        objective: investigation.objective,
        claimText,
        pageTitle,
        markdown: data.markdown,
      });
      if (!content) return null;
      const published = data.metadata.publishedTime ?? data.metadata['article:published_time'];
      const date = published ? new Date(published) : null;
      const sourceId = `firecrawl-${createHash('sha256').update(finalUrl.href).update('\n').update(content).digest('hex')}`;
      return {
        ...provenance(finalUrl),
        sourceId,
        chunkId: `${sourceId}-0`,
        title: pageTitle,
        url: finalUrl.href,
        content,
        publishedAt: date && Number.isFinite(date.getTime()) ? date : null,
        references: null,
        score: 0,
      } satisfies SearchKbHit;
    }),
  );

  if (pages.length && pages.every((page) => page.status === 'rejected')) {
    throw new Error('Firecrawl no pudo extraer las páginas.');
  }
  const hits = pages.flatMap((page) =>
    page.status === 'fulfilled' && page.value ? [page.value] : [],
  );
  return [...new Map(hits.map((hit) => [hit.sourceId, hit])).values()];
}
