import {
  VERIFICATION_MESSAGE_LIMIT,
  VERDICT_LABELS,
  type VerificationChatResponse,
  type VerdictLabel,
} from '@veria/shared';
import { chat, type ChatMessage, type ChatOptions } from '../llm/client.js';
import type { SearchKbHit } from '../tools/search-kb.js';
import type { SpokenWebFallback } from './spoken-factcheck.js';

export const GENERAL_TOOLS = [
  'lookup_person',
  'search_kb',
  'search_bills',
  'search_polls',
  'search_patrimony',
  'search_statements',
  'search_posts',
  'get_attendance',
  'rank_attendance',
] as const;

export type GeneralToolName = (typeof GENERAL_TOOLS)[number];

export type GeneralToolCall = {
  tool: GeneralToolName;
  query: string;
  personNames: string[];
};

export type GeneralChatTurn = {
  role: 'user' | 'assistant';
  content: string;
};

const planOptions: ChatOptions = { model: 'fast', maxTokens: 2048, temperature: 0 };
const answerOptions: ChatOptions = { model: 'judge', maxTokens: 4096, temperature: 0 };
const unknownReply = 'No tengo información suficiente para responder eso.';

const missionPrompt = `Sos el planificador de VerIA, un asistente de información política de Chile.
Leé el mensaje y el historial. Escribí la misión: qué tiene que lograr la respuesta, en una frase autónoma en español. No des por ciertos los datos que afirma el usuario.
Elegí las herramientas mínimas para cumplirla. Máximo 4. Cada una lleva query (consulta en español) y personNames (nombres propios tal como aparecen, o []).
Herramientas:
- lookup_person: ficha de la nómina (cargo, partido, distrito, región, período)
- search_kb: leyes, constitución, documentos oficiales, presupuesto, noticias, sesiones, wiki
- search_bills: proyectos de ley, boletín, tramitación y votaciones
- search_polls: encuestas, aprobación, imagen, conocimiento
- search_patrimony: declaración de patrimonio e intereses
- search_statements: declaraciones públicas e intervenciones de sala ya guardadas
- search_posts: publicaciones en X
- get_attendance: asistencia a sala de personas nombradas
- rank_attendance: quién tiene más o menos asistencia o inasistencias
Si es un saludo o una pregunta sobre cómo usar el chat, tools vacío y directReply con la respuesta breve.
Si hace falta consultar datos, directReply null. No contestes ahí una pregunta factual.
Devuelve solo JSON {"mission":"...","directReply":null,"tools":[{"tool":"search_kb","query":"...","personNames":[]}]}`;

const fulfillPrompt = `Sos VerIA. Cumplí la misión del usuario con los fragmentos recibidos.
No estás obligado a verificar: podés explicar, listar, comparar, resumir, aclarar o comprobar, según la misión.
Usá solo esos fragmentos. Una inferencia vale solo si un fragmento la sostiene; decilo en la respuesta. No inventes nombres, cifras, fechas ni citas.
Si el fragmento dice que un nombre es ambiguo, preguntá a quién se refiere y marcá fulfilled true.
Si no alcanzan para cumplir la misión, fulfilled false. En reply decí que no lo sabés y qué dato falta. No completes con conocimiento externo.
verdict solo si la misión es comprobar un hecho y los fragmentos lo cierran: ${VERDICT_LABELS.filter((label) => label !== 'unverifiable').join(', ')}. Si no es una verificación o no cierra, verdict null.
refs son los números de los fragmentos que usaste. Vacío si no usaste ninguno.
Devuelve solo JSON {"fulfilled":true,"reply":"...","refs":[1],"verdict":null}.`;

type MissionPlan = {
  mission: string;
  directReply: string | null;
  tools: GeneralToolCall[];
};

type Fulfillment = {
  fulfilled: boolean;
  reply: string;
  refs: number[];
  verdict: VerdictLabel | null;
};

function parseJson(raw: string): unknown {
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

function isToolName(value: unknown): value is GeneralToolName {
  return typeof value === 'string' && (GENERAL_TOOLS as readonly string[]).includes(value);
}

function asNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((name): name is string => typeof name === 'string')
    .map((name) => name.trim())
    .filter(Boolean)
    .slice(0, 4);
}

export function parseMissionPlan(raw: string, message: string): MissionPlan {
  const parsed = parseJson(raw) as {
    mission?: unknown;
    directReply?: unknown;
    tools?: unknown;
  } | null;
  const mission =
    typeof parsed?.mission === 'string' && parsed.mission.trim()
      ? parsed.mission.trim().slice(0, VERIFICATION_MESSAGE_LIMIT)
      : message.trim().slice(0, VERIFICATION_MESSAGE_LIMIT);
  const directReply =
    typeof parsed?.directReply === 'string' && parsed.directReply.trim()
      ? parsed.directReply.trim().slice(0, VERIFICATION_MESSAGE_LIMIT)
      : null;
  const seen = new Set<string>();
  const tools: GeneralToolCall[] = [];
  if (Array.isArray(parsed?.tools)) {
    for (const call of parsed.tools) {
      if (!call || typeof call !== 'object') continue;
      const tool = 'tool' in call ? call.tool : undefined;
      if (!isToolName(tool)) continue;
      const query =
        'query' in call && typeof call.query === 'string' && call.query.trim()
          ? call.query.trim().slice(0, 500)
          : message.trim().slice(0, 500);
      const personNames = asNames('personNames' in call ? call.personNames : undefined);
      const key = `${tool}\n${query}\n${personNames.join('|')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      tools.push({ tool, query, personNames });
      if (tools.length === 4) break;
    }
  }
  if (!directReply && !tools.length) {
    tools.push({ tool: 'search_kb', query: message.trim().slice(0, 500), personNames: [] });
  }
  return { mission, directReply: tools.length ? null : directReply, tools };
}

function parseFulfillment(raw: string, hitCount: number): Fulfillment | null {
  const parsed = parseJson(raw) as {
    fulfilled?: unknown;
    reply?: unknown;
    refs?: unknown;
    verdict?: unknown;
  } | null;
  if (typeof parsed?.reply !== 'string' || !parsed.reply.trim()) return null;
  const refs = Array.isArray(parsed.refs)
    ? [
        ...new Set(
          parsed.refs.filter(
            (ref): ref is number => Number.isInteger(ref) && ref >= 1 && ref <= hitCount,
          ),
        ),
      ]
    : [];
  const verdict =
    typeof parsed.verdict === 'string' &&
    (VERDICT_LABELS as readonly string[]).includes(parsed.verdict) &&
    parsed.verdict !== 'unverifiable' &&
    refs.length
      ? (parsed.verdict as VerdictLabel)
      : null;
  const reply = parsed.reply.trim();
  const grounded = refs.length > 0 || /[?¿]/.test(reply);
  const fulfilled = parsed.fulfilled === true && parsed.verdict !== 'unverifiable' && grounded;
  return {
    fulfilled,
    reply: fulfilled || parsed.fulfilled !== true ? reply : unknownReply,
    refs: fulfilled ? refs : [],
    verdict: fulfilled ? verdict : null,
  };
}

function evidencePayload(hits: SearchKbHit[]) {
  return hits.map(({ title, kind, publishedAt, content }, index) => ({
    ref: index + 1,
    title,
    kind,
    publishedAt,
    content: content.slice(0, 1200),
  }));
}

function citedSources(hits: SearchKbHit[], refs: number[]) {
  const sources = new Map<string, { title: string; url: string | null }>();
  for (const ref of refs) {
    const hit = hits[ref - 1];
    if (!hit || sources.has(hit.sourceId)) continue;
    const url = hit.url && urlForCitation(hit.url);
    sources.set(hit.sourceId, { title: hit.title, url });
  }
  return [...sources.values()];
}

function urlForCitation(value: string): string | null {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
}

export async function answerGeneralChat(
  input: { message: string; history?: GeneralChatTurn[] },
  runTools: (calls: GeneralToolCall[]) => Promise<SearchKbHit[]>,
  runChat: (messages: ChatMessage[], options?: ChatOptions) => Promise<string> = chat,
  web?: SpokenWebFallback,
): Promise<VerificationChatResponse> {
  const message = input.message.trim().slice(0, VERIFICATION_MESSAGE_LIMIT);
  const history = (input.history ?? [])
    .filter((turn) => (turn.role === 'user' || turn.role === 'assistant') && turn.content.trim())
    .slice(-6)
    .map((turn) => ({
      role: turn.role,
      content: turn.content.trim().slice(0, VERIFICATION_MESSAGE_LIMIT),
    }));

  let plan: MissionPlan;
  try {
    plan = parseMissionPlan(
      await runChat(
        [
          { role: 'system', content: missionPrompt },
          { role: 'user', content: JSON.stringify({ message, history }) },
        ],
        planOptions,
      ),
      message,
    );
  } catch {
    plan = parseMissionPlan('', message);
  }

  if (plan.directReply) {
    return { reply: plan.directReply, claim: null, verdict: null, sources: [] };
  }

  let hits = await runTools(plan.tools);
  let fulfillment = await fulfill(plan.mission, hits, runChat);
  let webSearch: 'searched' | 'unavailable' | undefined;

  if (!fulfillment.fulfilled && web) {
    let external: SearchKbHit[] = [];
    try {
      external = await web.search({ sentence: plan.mission, pastSpeech: false });
      webSearch = 'searched';
    } catch {
      webSearch = 'unavailable';
    }
    if (external.length) {
      const seen = new Set(hits.map((hit) => hit.chunkId));
      hits = [...hits, ...external.filter((hit) => !seen.has(hit.chunkId))].slice(0, 16);
      const withWeb = await fulfill(plan.mission, hits, runChat);
      fulfillment = withWeb.reply ? withWeb : fulfillment;
      if (withWeb.fulfilled) {
        const cited = new Set(withWeb.refs.map((ref) => hits[ref - 1]?.sourceId));
        const used = external.filter(
          (hit) => hit.sourceId.startsWith('firecrawl-') && cited.has(hit.sourceId),
        );
        if (used.length) await web.index(used);
      }
    }
  }

  const reply = fulfillment.reply || unknownReply;
  return {
    reply: fulfillment.fulfilled ? reply : reply || unknownReply,
    claim: plan.mission,
    verdict: fulfillment.fulfilled ? fulfillment.verdict : null,
    ...(webSearch ? { webSearch } : {}),
    sources: fulfillment.fulfilled ? citedSources(hits, fulfillment.refs) : [],
  };
}

async function fulfill(
  mission: string,
  hits: SearchKbHit[],
  runChat: (messages: ChatMessage[], options?: ChatOptions) => Promise<string>,
): Promise<Fulfillment> {
  const messages: ChatMessage[] = [
    { role: 'system', content: fulfillPrompt },
    { role: 'user', content: JSON.stringify({ mission, evidence: evidencePayload(hits) }) },
  ];
  try {
    const first = parseFulfillment(await runChat(messages, answerOptions), hits.length);
    if (first) return first;
    const second = parseFulfillment(
      await runChat(
        [...messages, { role: 'user', content: 'Responde solo con el objeto JSON requerido.' }],
        answerOptions,
      ),
      hits.length,
    );
    if (second) return second;
  } catch {
    return { fulfilled: false, reply: unknownReply, refs: [], verdict: null };
  }
  return {
    fulfilled: false,
    reply: hits.length
      ? 'Encontré material en la base, pero no alcanza para responder con seguridad.'
      : unknownReply,
    refs: [],
    verdict: null,
  };
}
