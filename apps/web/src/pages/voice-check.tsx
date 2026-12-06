import {
  SPOKEN_FACTCHECK_STREAM,
  spokenFactcheckEventSchema,
  spokenFactcheckSchema,
  type FactcheckKind,
  type SpokenFactcheck,
  type VerdictLabel,
} from '@veria/shared';
import { sameSpokenWords, type TranscriptUpdate } from './sentences';

export const apiBase = (import.meta.env.VITE_API_URL ?? 'http://localhost:3001').replace(/\/$/, '');

const KIND_LABEL: Record<FactcheckKind, string> = {
  law: 'ley',
  ministry_doc: 'ministerio',
  chamber_session: 'congreso',
  serve_record: 'asistencia',
  news: 'noticia',
  social_post: 'publicación',
  statement: 'declaración',
};

const VERDICT_LABEL: Record<VerdictLabel, string> = {
  true: 'Verdadero',
  mostly_true: 'Casi verdadero',
  mixture: 'Mixto',
  mostly_false: 'Casi falso',
  false: 'Falso',
  unverifiable: 'Incompleto',
};

export type LiveSentence = {
  id: string;
  text: string;
  checking: boolean;
  searchingWeb: boolean;
  factcheck: SpokenFactcheck | null;
};

export type SpokenSpeaker = {
  personId?: string;
  speakerName?: string;
  allowWebSearch?: boolean;
};

async function factcheckLive(
  text: string,
  speaker: SpokenSpeaker,
  onWebSearch: () => void,
): Promise<SpokenFactcheck | null> {
  try {
    const response = await fetch(`${apiBase}/sentences/factcheck`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: SPOKEN_FACTCHECK_STREAM },
      body: JSON.stringify({
        text,
        ...(speaker.personId ? { personId: speaker.personId } : {}),
        ...(speaker.speakerName ? { speakerName: speaker.speakerName } : {}),
        allowWebSearch: speaker.allowWebSearch === true,
      }),
    });
    if (!response.ok) {
      console.warn('[veria] factcheck falló', response.status);
      return null;
    }
    if (!response.headers.get('Content-Type')?.includes(SPOKEN_FACTCHECK_STREAM)) {
      const payload = spokenFactcheckSchema.parse(await response.json());
      console.info('[veria] factcheck', payload);
      return payload;
    }
    const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
    if (!reader) return null;
    try {
      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = spokenFactcheckEventSchema.parse(JSON.parse(line));
          if (event.type === 'web_search') onWebSearch();
          if (event.type === 'result') {
            console.info('[veria] factcheck', event.result);
            return event.result;
          }
          if (event.type === 'error') return null;
        }
      }
    } finally {
      reader.releaseLock();
    }
    return null;
  } catch (err) {
    console.warn('[veria] factcheck sin respuesta', err);
    return null;
  }
}

export function mergeSpokenSentences(
  current: LiveSentence[],
  update: TranscriptUpdate,
): { sentences: LiveSentence[]; verify: LiveSentence[] } {
  const removed = new Set(update.removed);
  const revised = new Map(update.revised.map((item) => [item.index, item.text]));
  const verify: LiveSentence[] = [];
  const kept = current.flatMap((sentence, index) => {
    if (removed.has(index)) return [];
    const text = revised.get(index);
    if (!text || text === sentence.text) return [sentence];
    if (sameSpokenWords(text, sentence.text)) return [{ ...sentence, text }];
    const next = { ...sentence, id: crypto.randomUUID(), text, checking: false, searchingWeb: false, factcheck: null };
    verify.push(next);
    return [next];
  });
  const added = update.fresh.map((text) => ({
    id: crypto.randomUUID(),
    text,
    checking: false,
    searchingWeb: false,
    factcheck: null,
  }));
  verify.push(...added);
  return { sentences: [...kept, ...added], verify };
}

export function shownVerdict(sentence: LiveSentence) {
  if (!sentence.factcheck?.checkable) return null;
  return sentence.factcheck;
}

export async function verifySpokenSentence(
  id: string,
  text: string,
  speaker: SpokenSpeaker,
  update: (id: string, patch: Partial<LiveSentence>) => void,
): Promise<void> {
  console.info('[veria] oración cerrada', { text, personId: speaker.personId, speakerName: speaker.speakerName });
  let checkable = false;
  try {
    const check = await fetch(`${apiBase}/sentences/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    const payload = (await check.json().catch(() => null)) as { checkable?: boolean; error?: string } | null;
    console.info('[veria] clasificación', check.status, payload);
    if (check.ok) checkable = payload?.checkable === true;
  } catch (err) {
    console.warn('[veria] clasificación sin respuesta', err);
    checkable = false;
  }
  if (!checkable) {
    console.info('[veria] no se muestra: el clasificador no la marcó verificable');
    return;
  }
  update(id, { checking: true, searchingWeb: false });
  const factcheck = await factcheckLive(text, speaker, () => update(id, { searchingWeb: true }));
  update(id, { checking: false, searchingWeb: false, factcheck });
}

export function SentenceTranscript({ sentences, partial }: { sentences: LiveSentence[]; partial: string }) {
  return (
    <>
      <div className="chat-reply voice-sentences">
        {sentences.map((sentence) => (
          <div key={sentence.id} className="voice-sentence">
            <p>{sentence.text}</p>
            {sentence.checking ? (
              <span className="voice-checking">
                <span className="voice-checking-label">
                  {sentence.searchingWeb ? 'Buscando fuentes en la web…' : 'Verificando'}
                </span>
                <span className="voice-spinner" aria-hidden="true" />
              </span>
            ) : shownVerdict(sentence) ? (
              <span className={`voice-flag voice-flag-${shownVerdict(sentence)!.label}`}>
                {VERDICT_LABEL[shownVerdict(sentence)!.label]}
                {shownVerdict(sentence)!.label === 'unverifiable' ? '' : ` ${shownVerdict(sentence)!.score}`}
              </span>
            ) : null}
          </div>
        ))}
      </div>
      <p className="muted">{partial}</p>
    </>
  );
}

export function FactcheckPanel({ sentences, framed = true }: { sentences: LiveSentence[]; framed?: boolean }) {
  const checks = [...sentences].reverse().filter((sentence) => sentence.checking || shownVerdict(sentence));
  return (
    <section className={framed ? 'voice-box' : 'voice-checks'} aria-label="Fact-check">
      <h2>Fact-check</h2>
      {checks.length === 0 ? <p className="muted">Las oraciones con veredicto aparecen acá.</p> : null}
      {checks.map((sentence) => {
        const verdict = shownVerdict(sentence);
        return (
          <article key={sentence.id} className="voice-check">
            <p>{sentence.text}</p>
            {sentence.checking || !verdict ? (
              <span className="voice-checking">
                <span className="voice-checking-label">
                  {sentence.searchingWeb ? 'Buscando fuentes en la web…' : 'Verificando'}
                </span>
                <span className="voice-spinner" aria-hidden="true" />
              </span>
            ) : (
              <>
                <p className={`voice-score voice-flag-${verdict.label}`}>
                  {verdict.label === 'unverifiable'
                    ? VERDICT_LABEL[verdict.label]
                    : `${VERDICT_LABEL[verdict.label]} · ${verdict.score}/100`}
                </p>
                <p className="muted">{verdict.kinds.map((kind) => KIND_LABEL[kind]).join(', ')}</p>
                <p>{verdict.rationale}</p>
                {verdict.webSearch === 'unavailable' ? <p className="muted">La búsqueda web no estuvo disponible.</p> : null}
                {verdict.webSearch === 'searched' ? <p className="muted">Se consultaron fuentes web.</p> : null}
                {verdict.sources.length ? (
                  <ul className="voice-sources">
                    {verdict.sources.map((source) => (
                      <li key={source.title}>
                        {source.url ? <a href={source.url}>{source.title}</a> : source.title}
                        <span className="muted"> · {KIND_LABEL[source.kind]}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            )}
          </article>
        );
      })}
    </section>
  );
}
