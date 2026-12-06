import type { FactcheckKind, SpokenFactcheck, VerdictLabel } from '@veria/shared';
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
  factcheck: SpokenFactcheck | null;
};

export type SpokenSpeaker = {
  personId?: string;
  speakerName?: string;
};

async function factcheckLive(text: string, speaker: SpokenSpeaker): Promise<SpokenFactcheck | null> {
  try {
    const response = await fetch(`${apiBase}/sentences/factcheck`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        ...(speaker.personId ? { personId: speaker.personId } : {}),
        ...(speaker.speakerName ? { speakerName: speaker.speakerName } : {}),
      }),
    });
    const payload = (await response.json().catch(() => null)) as SpokenFactcheck | { error?: string } | null;
    if (!response.ok) {
      console.warn('[veria] factcheck falló', response.status, payload);
      return null;
    }
    console.info('[veria] factcheck', payload);
    return payload as SpokenFactcheck;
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
    const next = { ...sentence, id: crypto.randomUUID(), text, checking: false, factcheck: null };
    verify.push(next);
    return [next];
  });
  const added = update.fresh.map((text) => ({
    id: crypto.randomUUID(),
    text,
    checking: false,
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
  update(id, { checking: true });
  const factcheck = await factcheckLive(text, speaker);
  update(id, { checking: false, factcheck });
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
                <span className="voice-checking-label">Verificando</span>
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
                <span className="voice-checking-label">Verificando</span>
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
