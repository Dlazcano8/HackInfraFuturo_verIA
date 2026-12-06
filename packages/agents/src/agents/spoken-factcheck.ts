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
import { claimsAttendance, claimsPastSpeech, claimsUniversal } from './sentence-screen.js';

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

const missingPastSpeech =
  'No aparece en las declaraciones ni en las publicaciones guardadas de ese político.';

const incompleteUniversal =
  'No hay una evidencia indexada que contradiga directamente ese «siempre» o «nunca». Sin esa negación, la afirmación queda incompleta.';

const spokenGuidance =
  'La oración es lo que acaba de decir quien habla. Verificá si lo que afirma es cierto, no si acaba de pronunciarlo. Si niega haber dicho o publicado algo, contrastalo con sus publicaciones y declaraciones anteriores: una frase del mismo sentido alcanza aunque la transcripción cambie una palabra, como historia por dictadura. Si ese dicho anterior existe, la negación es false. No confirmes la oración con un fragmento que solo la repite. Un «siempre» o un «nunca» (o «jamás») no se cierra por falta de respaldo. Buscá solo una evidencia concreta que lo niegue directo: para «nunca», un caso comprobable en que sí lo hizo o lo dijo; para «siempre», un dicho o un hecho específico y comparable que diga lo contrario. Si esa negación no está en los fragmentos, usa unverifiable y no cites fuentes de más. No uses false porque falte una confirmación ni true porque nadie lo haya contradicho. La ausencia de un registro no prueba que un hecho externo sea falso: si los fragmentos no lo contestan, usa unverifiable. Una fuente serve_record de asistencia de esa misma persona sirve para comprobar su presencia en sala: si dice 100% o todas las sesiones y el registro muestra menos, usa false; si coincide, usa true. No uses la asistencia de otra persona.';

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
  const universal = claimsUniversal(sentence);
  let hits = evidenceForSpokenClaim(await retrieve(plan.kinds), sentence);
  if (!hits.length && !web && (universal || plan.pastSpeech)) {
    return {
      checkable: true,
      kinds: plan.kinds,
      score: 0,
      label: 'unverifiable',
      rationale: universal ? incompleteUniversal : missingPastSpeech,
      sources: [],
    };
  }

  const claim = {
    id: randomUUID(),
    text: speakerName ? `${speakerName} afirma: ${sentence}` : sentence,
    sourceIds: [],
  };
  const judge = (evidence: SearchKbHit[]) =>
    judgeEvidence(claim, evidence, undefined, runChat, { guidance: spokenGuidance });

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
  const missingSupport = verdict.rationale.includes('no entregó evidencia');
  return spokenFactcheckSchema.parse({
    checkable: true,
    kinds: [...new Set([...plan.kinds, ...citations.map(({ kind }) => kind)])],
    score: Math.max(0, Math.min(100, Math.round(verdict.confidence * 100))),
    label: verdict.label,
    rationale:
      universal && verdict.label === 'unverifiable' && missingSupport
        ? incompleteUniversal
        : cleanRationale(verdict.rationale),
    webSearch,
    sources: citations,
  });
}
