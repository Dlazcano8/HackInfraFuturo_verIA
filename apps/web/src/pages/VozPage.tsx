import { useRef, useState } from 'react';
import type { Politician } from '../politicos/model';
import { downsample, pcm16ToBase64, sttSocketUrl, TARGET_RATE } from './live-audio';
import { PoliticoPicker } from './PoliticoPicker';
import { noteCommit, notePartial, type LiveTranscript, type TranscriptUpdate } from './sentences';
import { VodFeed } from './VodFeed';
import {
  apiBase,
  FactcheckPanel,
  mergeSpokenSentences,
  SentenceTranscript,
  verifySpokenSentence,
  type LiveSentence,
} from './voice-check';

type Capture = {
  context: AudioContext;
  stream: MediaStream;
  socket: WebSocket;
};

export function VozPage() {
  const [status, setStatus] = useState('');
  const [sentences, setSentences] = useState<LiveSentence[]>([]);
  const [partial, setPartial] = useState('');
  const [listening, setListening] = useState(false);
  const [saving, setSaving] = useState(false);
  const [allowWebSearch, setAllowWebSearch] = useState(false);
  const [politician, setPolitician] = useState<Politician | null>(null);
  const [mode, setMode] = useState<'live' | 'video'>('live');
  const captureRef = useRef<Capture | null>(null);
  const politicianRef = useRef(politician);
  const allowWebSearchRef = useRef(allowWebSearch);
  politicianRef.current = politician;
  allowWebSearchRef.current = allowWebSearch;
  const transcriptRef = useRef<LiveTranscript>({ lines: [], partial: '', segment: [], held: [], committed: '' });
  const sentencesRef = useRef<LiveSentence[]>([]);

  function commitSentences(next: LiveSentence[]) {
    sentencesRef.current = next;
    setSentences(next);
  }

  function patchSentence(id: string, patch: Partial<LiveSentence>) {
    commitSentences(sentencesRef.current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function publish(update: TranscriptUpdate) {
    if (update.fresh.length === 0 && update.revised.length === 0 && update.removed.length === 0) return;
    const speaker = politicianRef.current;
    const merged = mergeSpokenSentences(sentencesRef.current, update);
    commitSentences(merged.sentences);
    for (const sentence of merged.verify) {
      void verifySpokenSentence(
        sentence.id,
        sentence.text,
        {
          personId: speaker?.id,
          speakerName: speaker?.nombre,
          allowWebSearch: allowWebSearchRef.current,
        },
        patchSentence,
      );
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
    setStatus('Conectando…');
    setPartial('');
    transcriptRef.current = {
      lines: sentencesRef.current.map((sentence) => sentence.text),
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

    const socket = new WebSocket(sttSocketUrl(token));
    const context = new AudioContext();
    captureRef.current = { context, stream, socket };

    socket.onmessage = (event) => {
      const data = JSON.parse(String(event.data)) as { message_type?: string; text?: string; error?: string };
      if (data.message_type === 'partial_transcript' || data.message_type === 'final_transcript') {
        const result = notePartial(transcriptRef.current, data.text ?? '');
        transcriptRef.current = result.state;
        setPartial(result.state.partial);
        publish(result);
      }
      if (data.message_type === 'committed_transcript' && data.text) {
        const result = noteCommit(transcriptRef.current, data.text);
        transcriptRef.current = result.state;
        setPartial('');
        publish(result);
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
    setStatus('Escuchando');
  }

  return (
    <section className="page fc">
      <div className="fc-card">
        <header className="fc-card-head">
          <div className="fc-switch" role="tablist" aria-label="Fuente">
            <button
              type="button"
              role="tab"
              id="fc-tab-live"
              aria-selected={mode === 'live'}
              aria-controls="fc-live"
              onClick={() => setMode('live')}
            >
              En vivo
              {listening ? <span className="fc-dot" aria-hidden="true" /> : null}
            </button>
            <button
              type="button"
              role="tab"
              id="fc-tab-video"
              aria-selected={mode === 'video'}
              aria-controls="fc-video"
              onClick={() => setMode('video')}
            >
              Video
            </button>
          </div>
          <div className="fc-card-tools">
            <PoliticoPicker selected={politician} onSelect={setPolitician} />
            <label className="voice-web-toggle">
              <input
                type="checkbox"
                role="switch"
                checked={allowWebSearch}
                onChange={(event) => setAllowWebSearch(event.target.checked)}
                aria-checked={allowWebSearch}
              />
              <span className="voice-web-slider" aria-hidden="true" />
              Buscar en la web
            </label>
          </div>
        </header>

        <div
          className="fc-stage"
          role="tabpanel"
          id="fc-live"
          aria-labelledby="fc-tab-live"
          hidden={mode !== 'live'}
        >
          <div className="fc-source">
            <div className="fc-toolbar">
              <button
                type="button"
                className={listening ? 'fc-primary is-live' : 'fc-primary'}
                onClick={() => {
                  if (listening) {
                    stop();
                    setStatus('');
                    return;
                  }
                  void listen();
                }}
              >
                {listening ? <span className="fc-rec" aria-hidden="true" /> : null}
                {listening ? 'Detener' : 'Escuchar'}
              </button>
              {status ? (
                <p className={listening ? 'fc-status is-live' : 'fc-status'} role="status">
                  {status}
                </p>
              ) : null}
              {sentences.length > 0 ? (
                <button
                  type="button"
                  className="fc-quiet"
                  onClick={() => void saveDeclaration()}
                  disabled={listening || saving || !politician}
                >
                  {saving ? 'Guardando…' : 'Guardar declaración'}
                </button>
              ) : null}
            </div>
            <SentenceTranscript
              sentences={sentences}
              partial={partial}
              placeholder="Apretá Escuchar. Cada frase queda acá y el veredicto, al lado."
            />
          </div>
          <FactcheckPanel sentences={sentences} />
        </div>

        <div
          className="fc-stage"
          role="tabpanel"
          id="fc-video"
          aria-labelledby="fc-tab-video"
          hidden={mode !== 'video'}
        >
          <VodFeed politician={politician} allowWebSearch={allowWebSearch} active={mode === 'video'} />
        </div>
      </div>
    </section>
  );
}
