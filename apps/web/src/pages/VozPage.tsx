import { useRef, useState } from 'react';
import {
  SPOKEN_FACTCHECK_STREAM,
  spokenFactcheckEventSchema,
  spokenFactcheckSchema,
  type FactcheckKind,
  type SpokenFactcheck,
  type VerdictLabel,
} from '@veria/shared';
import type { Politician } from '../politicos/model';
import { PoliticoPicker } from './PoliticoPicker';
import { noteCommit, notePartial, type LiveTranscript } from './sentences';

const apiBase = (import.meta.env.VITE_API_URL ?? 'http://localhost:3001').replace(/\/$/, '');
const TARGET_RATE = 16_000;

type Capture = {
  context: AudioContext;
  stream: MediaStream;
  socket: WebSocket;
};

function downsample(input: Float32Array, fromRate: number): Int16Array {
  const ratio = fromRate / TARGET_RATE;
  const length = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(length);
  for (let i = 0; i < length; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j += 1) {
      sum += input[j] ?? 0;
      count += 1;
    }
    const sample = Math.max(-1, Math.min(1, count ? sum / count : 0));
    out[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return out;
}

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
  unverifiable: 'No verificable',
};

type LiveSentence = {
  id: string;
  text: string;
  phase: 'checking' | 'web' | 'error' | null;
  factcheck: SpokenFactcheck | null;
};

async function factcheckLive(
  sentence: { text: string; personId?: string; speakerName?: string },
  onWebSearch: () => void,
): Promise<SpokenFactcheck> {
  const response = await fetch(`${apiBase}/sentences/factcheck`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: SPOKEN_FACTCHECK_STREAM },
    body: JSON.stringify(sentence),
  });
  if (!response.ok) throw new Error('No se pudo verificar la oración.');
  if (!response.headers.get('Content-Type')?.includes(SPOKEN_FACTCHECK_STREAM)) {
    return spokenFactcheckSchema.parse(await response.json());
  }

  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
  if (!reader) throw new Error('La verificación no devolvió respuesta.');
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
        if (event.type === 'result') return event.result;
        if (event.type === 'error') throw new Error('No se pudo verificar la oración.');
        onWebSearch();
      }
    }
  } finally {
    reader.releaseLock();
  }
  throw new Error('La verificación se interrumpió antes del resultado.');
}

function shownVerdict(sentence: LiveSentence) {
  return sentence.factcheck?.checkable ? sentence.factcheck : null;
}

function FactcheckPanel({ sentences }: { sentences: LiveSentence[] }) {
  const checks = [...sentences].reverse().filter((sentence) => sentence.phase || shownVerdict(sentence));
  return (
    <section className="voice-box" aria-label="Fact-check">
      <h2>Fact-check</h2>
      {checks.length === 0 ? <p className="muted">Las oraciones verificables aparecen acá.</p> : null}
      {checks.map((sentence) => {
        const verdict = shownVerdict(sentence);
        return (
          <article key={sentence.id} className="voice-check">
            <p>{sentence.text}</p>
            {sentence.phase === 'error' ? (
              <p role="status">No se pudo verificar la oración.</p>
            ) : !verdict ? (
              <span className="voice-checking">
                <span className="voice-checking-label">
                  {sentence.phase === 'web' ? 'Buscando fuentes en la web…' : 'Verificando'}
                </span>
                <span className="voice-spinner" aria-hidden="true" />
              </span>
            ) : (
              <>
                <p className={`voice-score voice-flag-${verdict.label}`}>
                  {VERDICT_LABEL[verdict.label]}
                  {verdict.label !== 'unverifiable' && ` · ${verdict.score}/100`}
                </p>
                <p className="muted">{verdict.kinds.map((kind) => KIND_LABEL[kind]).join(', ')}</p>
                <p>{verdict.rationale}</p>
                {verdict.webSearch === 'unavailable' && (
                  <p className="muted">La búsqueda web no estuvo disponible.</p>
                )}
                {verdict.webSearch === 'searched' && (
                  <p className="muted">Se consultaron fuentes web.</p>
                )}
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

function pcm16ToBase64(samples: Int16Array): string {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i] ?? 0);
  return btoa(binary);
}

export function VozPage() {
  const [status, setStatus] = useState('Listo.');
  const [sentences, setSentences] = useState<LiveSentence[]>([]);
  const [partial, setPartial] = useState('');
  const [listening, setListening] = useState(false);
  const [saving, setSaving] = useState(false);
  const [politician, setPolitician] = useState<Politician | null>(null);
  const captureRef = useRef<Capture | null>(null);
  const politicianRef = useRef(politician);
  politicianRef.current = politician;
  const transcriptRef = useRef<LiveTranscript>({ lines: [], partial: '', segment: [], held: [], committed: '' });

  function publish(fresh: string[]) {
    if (fresh.length === 0) return;
    const speaker = politicianRef.current;
    const personId = speaker?.id;
    const next = fresh.map((text) => ({
      id: crypto.randomUUID(),
      text,
      phase: null,
      factcheck: null,
    }));
    setSentences((current) => [...current, ...next]);
    for (const sentence of next) {
      void verifySentence(sentence.id, sentence.text, personId, speaker?.nombre);
    }
  }

  async function verifySentence(id: string, text: string, personId?: string, speakerName?: string) {
    console.info('[veria] oración cerrada', { text, personId, speakerName });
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
    const update = (phase: LiveSentence['phase'], factcheck: SpokenFactcheck | null = null) => {
      setSentences((current) =>
        current.map((item) => (item.id === id ? { ...item, phase, factcheck } : item)),
      );
    };
    update('checking');
    try {
      const factcheck = await factcheckLive({ text, personId, speakerName }, () => update('web'));
      update(null, factcheck);
    } catch {
      update('error');
    }
  }

  async function saveDeclaration() {
    if (!politician || listening || saving || sentences.length === 0) return;
    setSaving(true);
    setStatus('Guardando declaración…');
    try {
      const response = await fetch(`${apiBase}/declarations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          personId: politician.id,
          nombre: politician.nombre,
          cargo: politician.cargo,
          sentences: sentences.map((sentence) => sentence.text),
        }),
      });
      const payload = (await response.json()) as { title?: string; error?: string };
      if (!response.ok) throw new Error(payload.error ?? 'No se pudo guardar la declaración.');
      setStatus(`Declaración guardada: ${payload.title ?? politician.nombre}`);
    } catch (err: unknown) {
      setStatus(err instanceof Error ? err.message : 'No se pudo guardar la declaración.');
    } finally {
      setSaving(false);
    }
  }

  function stop() {
    const capture = captureRef.current;
    captureRef.current = null;
    capture?.socket.close();
    capture?.stream.getTracks().forEach((track) => track.stop());
    void capture?.context.close();
    setListening(false);
    setPartial('');
  }

  async function listen() {
    if (listening) return;
    setStatus('Pidiendo token…');
    setPartial('');
    transcriptRef.current = {
      lines: sentences.map((sentence) => sentence.text),
      partial: '',
      segment: [],
      held: [],
      committed: '',
    };

    let token = '';
    try {
      const response = await fetch(`${apiBase}/stt/token`, { method: 'POST' });
      const payload = (await response.json()) as { token?: string; error?: string };
      if (!response.ok || !payload.token) {
        throw new Error(payload.error ?? `El API respondió HTTP ${response.status}`);
      }
      token = payload.token;
    } catch (err: unknown) {
      setStatus(err instanceof Error ? err.message : String(err));
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch (err: unknown) {
      setStatus(err instanceof Error ? err.message : 'No se pudo usar el micrófono.');
      return;
    }

    const params = new URLSearchParams({
      model_id: 'scribe_v3_live',
      token,
      audio_format: 'pcm_16000',
      commit_strategy: 'turn_prediction',
      vad_silence_threshold_secs: '1.5',
      language_code: 'es',
    });
    const socket = new WebSocket(`wss://api.elevenlabs.io/v1/speech-to-text/realtime?${params.toString()}`);
    const context = new AudioContext();
    captureRef.current = { context, stream, socket };

    socket.onmessage = (event) => {
      const data = JSON.parse(String(event.data)) as { message_type?: string; text?: string; error?: string };
      if (data.message_type === 'partial_transcript' || data.message_type === 'final_transcript') {
        const result = notePartial(transcriptRef.current, data.text ?? '');
        transcriptRef.current = result.state;
        setPartial(result.state.partial);
        publish(result.fresh);
      }
      if (data.message_type === 'committed_transcript' && data.text) {
        const result = noteCommit(transcriptRef.current, data.text);
        transcriptRef.current = result.state;
        setPartial('');
        publish(result.fresh);
      }
      if (data.message_type === 'error' || data.message_type === 'auth_error') {
        setStatus(data.error ?? 'ElevenLabs cortó la transcripción.');
        stop();
      }
    };
    socket.onerror = () => setStatus('Se cayó la conexión con ElevenLabs.');
    socket.onclose = () => {
      if (captureRef.current?.socket === socket) {
        stop();
        setStatus('Detenido.');
      }
    };

    await new Promise<void>((resolve, reject) => {
      socket.onopen = () => resolve();
      socket.addEventListener('error', () => reject(new Error('No se pudo abrir el websocket.')), { once: true });
    }).catch((err: unknown) => {
      stop();
      setStatus(err instanceof Error ? err.message : String(err));
    });
    if (socket.readyState !== WebSocket.OPEN) return;

    const source = context.createMediaStreamSource(stream);
    const processor = context.createScriptProcessor(4096, 1, 1);
    const mute = context.createGain();
    mute.gain.value = 0;
    source.connect(processor);
    processor.connect(mute);
    mute.connect(context.destination);
    processor.onaudioprocess = (event) => {
      if (socket.readyState !== WebSocket.OPEN) return;
      const channel = event.inputBuffer.getChannelData(0);
      const pcm = downsample(channel, context.sampleRate);
      socket.send(
        JSON.stringify({
          message_type: 'input_audio_chunk',
          audio_base_64: pcm16ToBase64(pcm),
          commit: false,
          sample_rate: TARGET_RATE,
        }),
      );
    };

    setListening(true);
    setStatus('Escuchando…');
  }

  return (
    <section className="page">
      <div className="voice-boxes">
        <section className="voice-box">
          <h2>En vivo</h2>
          <PoliticoPicker selected={politician} onSelect={setPolitician} />
          <h3>Voz</h3>
          <div className="chat-actions">
            <button type="button" onClick={() => void listen()} disabled={listening}>
              Escuchar
            </button>
            <button
              type="button"
              onClick={() => {
                stop();
                setStatus('Detenido.');
              }}
            >
              Parar
            </button>
            <button
              type="button"
              onClick={() => void saveDeclaration()}
              disabled={listening || saving || !politician || sentences.length === 0}
            >
              Guardar declaración
            </button>
          </div>
          <p>{status}</p>
          <div className="chat-reply voice-sentences">
            {sentences.map((sentence) => {
              const verdict = shownVerdict(sentence);
              return (
                <div key={sentence.id} className="voice-sentence">
                  <p>{sentence.text}</p>
                  {sentence.phase === 'checking' || sentence.phase === 'web' ? (
                    <span className="voice-checking">
                      <span className="voice-checking-label">
                        {sentence.phase === 'web' ? 'Buscando fuentes…' : 'Verificando'}
                      </span>
                      <span className="voice-spinner" aria-hidden="true" />
                    </span>
                  ) : verdict ? (
                    <span className={`voice-flag voice-flag-${verdict.label}`}>
                      {VERDICT_LABEL[verdict.label]} {verdict.label !== 'unverifiable' && verdict.score}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
          <p className="muted">{partial}</p>
        </section>
        <FactcheckPanel sentences={sentences} />
      </div>
    </section>
  );
}
