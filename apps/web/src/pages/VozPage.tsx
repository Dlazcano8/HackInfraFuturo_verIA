import { useRef, useState } from 'react';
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

async function postSentence(path: string, text: string): Promise<Response> {
  return fetch(`${apiBase}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
}

async function screenSentenceText(text: string, onCheckable: () => void): Promise<string | null> {
  try {
    const check = await postSentence('/sentences/check', text);
    if (!check.ok) return null;
    const verdict = (await check.json()) as { checkable?: boolean };
    if (verdict.checkable !== true) return null;
    onCheckable();
    const sourceResponse = await postSentence('/sentences/source', text);
    if (!sourceResponse.ok) return null;
    const payload = (await sourceResponse.json()) as { source?: string };
    return payload.source || null;
  } catch {
    return null;
  }
}

function pcm16ToBase64(samples: Int16Array): string {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i] ?? 0);
  return btoa(binary);
}

export function VozPage() {
  const [status, setStatus] = useState('Listo.');
  const [sentences, setSentences] = useState<
    { id: string; text: string; checking: boolean; source: string | null }[]
  >([]);
  const [partial, setPartial] = useState('');
  const [listening, setListening] = useState(false);
  const [saving, setSaving] = useState(false);
  const [politician, setPolitician] = useState<Politician | null>(null);
  const captureRef = useRef<Capture | null>(null);
  const transcriptRef = useRef<LiveTranscript>({ lines: [], partial: '', segment: [], held: [], committed: '' });

  function publish(fresh: string[]) {
    if (fresh.length === 0) return;
    const next = fresh.map((text) => ({
      id: crypto.randomUUID(),
      text,
      checking: false,
      source: null as string | null,
    }));
    setSentences((current) => [...current, ...next]);
    for (const sentence of next) {
      void screenSentenceText(sentence.text, () => {
        setSentences((current) =>
          current.map((item) => (item.id === sentence.id ? { ...item, checking: true } : item)),
        );
      }).then((source) => {
        setSentences((current) =>
          current.map((item) =>
            item.id === sentence.id ? { ...item, checking: false, source: source ?? item.source } : item,
          ),
        );
      });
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
            {sentences.map((sentence) => (
              <div key={sentence.id} className="voice-sentence">
                <p>{sentence.text}</p>
                {sentence.checking ? (
                  <span className="voice-checking">
                    <span className="voice-checking-label">Checkeando</span>
                    <span className="voice-spinner" aria-hidden="true" />
                  </span>
                ) : sentence.source ? (
                  <span className="voice-flag">Fuente: {sentence.source}</span>
                ) : null}
              </div>
            ))}
          </div>
          <p className="muted">{partial}</p>
        </section>
        <section className="voice-box" aria-label="Conectar a fuente">
          <h2>Conectar a fuente</h2>
        </section>
      </div>
    </section>
  );
}
