import { createHash } from 'node:crypto';
import type { SearchKbHit } from '@veria/agents';
import { z } from 'zod';

const DOMAINS = [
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
const OMIT = new Set(
  'para como sobre entre este esta esto dijo dicho nunca donde cuando quien ellos ellas años segun desde hasta'.split(
    ' ',
  ),
);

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

function matchesDomain(host: string, domain: string) {
  return host === domain || host.endsWith(`.${domain}`);
}

function officialUrl(raw: string) {
  if (!URL.canParse(raw)) return null;
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
  if (!DOMAINS.some((domain) => matchesDomain(url.hostname, domain))) return null;
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  return url;
}

function provenance(url: URL): Pick<SearchKbHit, 'kind' | 'authorityTier'> {
  if (
    matchesDomain(url.hostname, 'diariooficial.interior.gob.cl') ||
    /\/leychile(?:\/|$)/i.test(url.pathname)
  ) {
    return { kind: 'law', authorityTier: 5 };
  }
  if (matchesDomain(url.hostname, 'camara.cl') || matchesDomain(url.hostname, 'senado.cl')) {
    return { kind: 'chamber_session', authorityTier: 4 };
  }
  return { kind: 'ministry_doc', authorityTier: 4 };
}

function terms(text: string) {
  return (
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

function relevantPassage(markdown: string, query: string) {
  const wanted = new Set(
    terms(query).filter((word) => (word.length >= 4 || /^\d+$/.test(word)) && !OMIT.has(word)),
  );
  const plain = markdown.slice(0, 160_000).replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1');
  // Paragraphs stay together when possible. Sliding windows cover long official PDFs.
  const paragraphs = plain
    .split(/\n\s*\n/)
    .map((value) => value.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
  let passage = '';
  let best = 0;
  for (const [index, paragraph] of paragraphs.entries()) {
    const block = [paragraph, ...paragraphs.slice(index + 1, index + 3)].join(' ');
    for (let start = 0; start < paragraph.length; start += 1100) {
      const candidate = block.slice(start, start + 1650);
      const matches = new Set(terms(candidate).filter((word) => wanted.has(word))).size;
      if (matches > best && candidate.length >= 60) {
        best = matches;
        passage = candidate;
      }
    }
  }
  return passage;
}

export async function searchOfficialEvidence(
  apiKey: string,
  claim: { sentence: string; speakerName?: string; pastSpeech: boolean },
  request: typeof fetch = fetch,
): Promise<SearchKbHit[]> {
  const topic = claim.pastSpeech
    ? claim.sentence.replace(
        /^.{0,130}?\b(?:dije|dicho|publiqu[eé]|publicado|tuite[eé]|tuiteado)\b\s*(?:que\s+)?/iu,
        '',
      )
    : claim.sentence;
  const query = [claim.speakerName, topic]
    .filter(Boolean)
    .join(' ')
    .replace(/[^\p{L}\p{N}\s.,%-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 420);
  if (!query) return [];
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
      query,
      includeDomains: DOMAINS,
      sources: ['web'],
      limit: SEARCH_LIMIT,
      timeout: TIMEOUT_MS,
    }),
  );
  const candidates = new Map<string, { url: URL; title?: string }>();
  for (const result of results.data.web) {
    const url = officialUrl(result.url);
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
      if (data.metadata.sourceURL && !officialUrl(data.metadata.sourceURL)) return null;
      const finalUrl = officialUrl(data.metadata.url ?? data.metadata.sourceURL ?? url.href);
      const content = relevantPassage(data.markdown, query);
      if (!finalUrl || !content) return null;
      const published = data.metadata.publishedTime ?? data.metadata['article:published_time'];
      const date = published ? new Date(published) : null;
      const sourceId = `firecrawl-${createHash('sha256').update(finalUrl.href).update('\n').update(content).digest('hex')}`;
      return {
        ...provenance(finalUrl),
        sourceId,
        chunkId: `${sourceId}-0`,
        title: (data.metadata.title?.trim() || title?.trim() || finalUrl.hostname).slice(0, 300),
        url: finalUrl.href,
        content,
        publishedAt: date && Number.isFinite(date.getTime()) ? date : null,
        references: null,
        score: 0,
      } satisfies SearchKbHit;
    }),
  );
  if (pages.length && pages.every((page) => page.status === 'rejected'))
    throw new Error('Firecrawl no pudo extraer las páginas.');
  const hits = pages.flatMap((page) =>
    page.status === 'fulfilled' && page.value ? [page.value] : [],
  );
  return [...new Map(hits.map((hit) => [hit.sourceId, hit])).values()];
}
