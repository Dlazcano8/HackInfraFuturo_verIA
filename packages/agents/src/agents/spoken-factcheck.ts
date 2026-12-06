import { randomUUID } from 'node:crypto';
import {
  FACTCHECK_KINDS,
  spokenFactcheckSchema,
  type FactcheckKind,
  type SpokenFactcheck,
} from '@veria/shared';
import { chat, type ChatMessage, type ChatOptions } from '../llm/client.js';
import type { SearchKbHit } from '../tools/search-kb.js';
import { judgeEvidence } from './judge.js';
import { claimsAttendance, claimsPastSpeech } from './sentence-screen.js';

const planOptions: ChatOptions = { model: 'fast', maxTokens: 4096, temperature: 0 };

const planPrompt = `Decidí si la oración dicha en voz es una afirmación factchecable sobre Chile: una cifra, fecha, ley, cargo, resultado o un dicho concreto de un político. Opiniones, saludos y preguntas no lo son.
Si lo es, elegí uno o más tipos de fuente que puedan contener el dato. Podés marcar varios.
- law: Constitución y leyes
- ministry_doc: documentos de ministerio y presupuesto
- chamber_session: votaciones y sesiones del Congreso
- serve_record: asistencia a sala y otros registros públicos de un parlamentario
- news: noticias
- social_post: publicaciones en X de ese político
- statement: declaraciones ya guardadas de ese político
Si afirma, niega o retoma algo que ese político dijo, publicó o tuiteó antes, marca pastSpeech true. En ese caso hay que mirar sus declaraciones y sus publicaciones.
Si habla de asistencia, inasistencia o presencia en el Congreso, incluye serve_record.
Devuelve solo JSON {"checkable": false} o {"checkable": true, "kinds": ["law"], "pastSpeech": false}.`;

function parseJson(raw: string): unknown {
  const cleaned = raw.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('La respuesta no trae JSON.');
  return JSON.parse(cleaned.slice(start, end + 1));
}

function isFactcheckKind(kind: unknown): kind is FactcheckKind {
  return typeof kind === 'string' && (FACTCHECK_KINDS as readonly string[]).includes(kind);
}

const pastSpeechKinds = ['statement', 'social_post'] as const satisfies readonly FactcheckKind[];

export function parseSentencePlan(
  raw: string,
): { checkable: false } | { checkable: true; kinds: FactcheckKind[]; pastSpeech: boolean } {
  const value = parseJson(raw);
  if (!value || typeof value !== 'object' || !('checkable' in value) || value.checkable !== true) {
    return { checkable: false };
  }
  const pastSpeech = 'pastSpeech' in value && value.pastSpeech === true;
  const listed = 'kinds' in value && Array.isArray(value.kinds) ? value.kinds : [];
  const kinds = [...new Set([...listed.filter(isFactcheckKind), ...(pastSpeech ? pastSpeechKinds : [])])].slice(0, 6);
  if (!kinds.length) return { checkable: false };
  return { checkable: true, kinds, pastSpeech };
}

function cleanRationale(rationale: string): string {
  return rationale.replace(/\s*\(?\bS\d+\b\)?/g, '').replace(/\s{2,}/g, ' ').trim();
}

function citedSources(hits: SearchKbHit[], evidenceSourceIds: string[]) {
  const cited = new Set(evidenceSourceIds);
  const sources: Array<{ title: string; url: string | null; kind: FactcheckKind }> = [];
  const seen = new Set<string>();
  for (const hit of hits) {
    if (!cited.has(hit.sourceId) || seen.has(hit.sourceId) || !isFactcheckKind(hit.kind)) continue;
    seen.add(hit.sourceId);
    const url = hit.url && URL.canParse(hit.url) ? hit.url : null;
    sources.push({ title: hit.title, url, kind: hit.kind });
  }
  return sources;
}

const spokenGuidance =
  'La oración es lo que acaba de decir quien habla. Verificá si lo que afirma es cierto, no si acaba de pronunciarlo. Si niega haber dicho o publicado algo, buscá un dicho anterior directamente atribuible a quien habla: una frase del mismo sentido alcanza aunque la transcripción cambie una palabra, como historia por dictadura. Si ese dicho anterior existe, la negación es false. La ausencia de un registro o de una cita directa no prueba que algo no se dijo. Para hechos externos, exigí evidencia independiente: una fuente que solo repite la afirmación no alcanza. Si los fragmentos no contestan directamente, usa unverifiable. ' +
  'Una fuente serve_record de asistencia de esa misma persona sirve para comprobar su presencia en sala: si dice 100% o todas las sesiones y el registro muestra menos, usa false; si coincide, usa true. No uses la asistencia de otra persona.';

function foldWords(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function evidenceForSpokenClaim(hits: SearchKbHit[], sentence: string): SearchKbHit[] {
  const said = foldWords(sentence);
  if (said.length < 12) return hits;
  return hits.filter((hit) => hit.kind !== 'statement' || !foldWords(hit.content).includes(said));
}

export type SpokenWebFallback = {
  search: (claim: { sentence: string; speakerName?: string; pastSpeech: boolean }) => Promise<SearchKbHit[]>;
  index: (hits: SearchKbHit[]) => Promise<void>;
};

export async function factcheckSpokenSentence(
  text: string,
  retrieve: (kinds: FactcheckKind[]) => Promise<SearchKbHit[]>,
  runChat: (messages: ChatMessage[], options?: ChatOptions) => Promise<string> = chat,
  speakerName?: string,
  web?: SpokenWebFallback,
): Promise<SpokenFactcheck> {
  const sentence = text.trim();
  if (!sentence) return { checkable: false };
  const heard = speakerName ? `Político que está hablando: ${speakerName}\nOración: ${sentence}` : sentence;
  const planned = parseSentencePlan(
    await runChat(
      [
        { role: 'system', content: planPrompt },
        { role: 'user', content: heard },
      ],
      planOptions,
    ),
  );
  const firstPersonRemark = claimsPastSpeech(sentence);
  const pastSpeech = firstPersonRemark || (planned.checkable && planned.pastSpeech);
  const attendance = claimsAttendance(sentence);
  const plan = pastSpeech || attendance
    ? {
        checkable: true as const,
        kinds: [
          ...new Set([
            ...(planned.checkable ? planned.kinds : []),
            ...(pastSpeech ? pastSpeechKinds : []),
            ...(attendance ? (['serve_record'] as const) : []),
          ]),
        ],
        pastSpeech,
      }
    : planned;
  if (!plan.checkable) return { checkable: false };
  const claim = {
    id: randomUUID(),
    text: speakerName ? `${speakerName} afirma: ${sentence}` : sentence,
    sourceIds: [],
  };
  const judge = (hits: SearchKbHit[]) =>
    judgeEvidence(claim, hits, undefined, runChat, { guidance: spokenGuidance });

  let hits = evidenceForSpokenClaim(await retrieve(plan.kinds), sentence);
  let verdict = await judge(hits);
  let webSearch: 'searched' | 'unavailable' | undefined;
  if (web && verdict.label === 'unverifiable' && (!(firstPersonRemark || attendance) || speakerName)) {
    let external: SearchKbHit[] = [];
    try {
      external = await web.search({
        sentence,
        speakerName: firstPersonRemark || attendance ? speakerName : undefined,
        pastSpeech: plan.pastSpeech,
      });
      webSearch = 'searched';
    } catch {
      webSearch = 'unavailable';
    }
    if (external.length) {
      hits = [...hits, ...external];
      verdict = await judge(hits);
      if (verdict.label !== 'unverifiable') {
        const cited = new Set(verdict.evidenceSourceIds);
        const used = external.filter(({ sourceId }) => cited.has(sourceId));
        if (used.length) await web.index(used);
      }
    }
  }
  const citations = citedSources(hits, verdict.evidenceSourceIds);
  return spokenFactcheckSchema.parse({
    checkable: true,
    kinds: [...new Set([...plan.kinds, ...citations.map(({ kind }) => kind)])],
    score: Math.max(0, Math.min(100, Math.round(verdict.confidence * 100))),
    label: verdict.label,
    rationale: plan.pastSpeech && !hits.length
      ? 'No encontramos evidencia suficiente en las declaraciones ni en las publicaciones consultadas.'
      : cleanRationale(verdict.rationale),
    webSearch,
    sources: citations,
  });
}
