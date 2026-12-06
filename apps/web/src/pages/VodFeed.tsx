import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Politician } from '../politicos/model';
import { playFragmentedMp4, type FragmentedPlayback } from './fmp4';
import { downsample, pcm16ToBase64, sttSocketUrl, TARGET_RATE } from './live-audio';
import { noteCommit, notePartial, type LiveTranscript, type TranscriptUpdate } from './sentences';
import {
  apiBase,
  FactcheckPanel,
  mergeSpokenSentences,
  SentenceTranscript,
  verifySpokenSentence,
  type LiveSentence,
} from './voice-check';

const emptyTranscript = (): LiveTranscript => ({
  lines: [],
  partial: '',
  segment: [],
  held: [],
  committed: '',
});

type VodSession = {
  context: AudioContext | null;
  socket: WebSocket | null;
  starting: Promise<void> | null;
};

type ResolvedVideo = {
  videoId?: string;
  title?: string;
  durationSec?: number;
  videoType?: string;
  audioType?: string;
  error?: string;
};

export function VodFeed({
  politician,
  allowWebSearch = false,
  active = true,
}: {
  politician: Politician | null;
  allowWebSearch?: boolean;
  active?: boolean;
}) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [videoId, setVideoId] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [sentences, setSentences] = useState<LiveSentence[]>([]);
  const [partial, setPartial] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const playbackRef = useRef<FragmentedPlayback | null>(null);
  const sessionRef = useRef<VodSession>({ context: null, socket: null, starting: null });
  const transcriptRef = useRef<LiveTranscript>(emptyTranscript());
  const sentencesRef = useRef<LiveSentence[]>([]);
  const generationRef = useRef(0);
  const politicianRef = useRef(politician);
  const allowWebSearchRef = useRef(allowWebSearch);
  politicianRef.current = politician;
  allowWebSearchRef.current = allowWebSearch;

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

  function closeSocket() {
    const socket = sessionRef.current.socket;
    sessionRef.current.socket = null;
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
  }

  function commitUtterance() {
    const socket = sessionRef.current.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    socket.send(
      JSON.stringify({
        message_type: 'input_audio_chunk',
        audio_base_64: pcm16ToBase64(new Int16Array(1600)),
        commit: true,
        sample_rate: TARGET_RATE,
      }),
    );
  }

  function stopPlayback() {
    generationRef.current += 1;
    closeSocket();
    playbackRef.current?.stop();
    playbackRef.current = null;
  }

  useEffect(() => {
    return () => {
      stopPlayback();
      const session = sessionRef.current;
      void session.context?.close();
      session.context = null;
    };
  }, []);

  useEffect(() => {
    if (!active) videoRef.current?.pause();
  }, [active]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !videoId) return;
    const onPlay = () => {
      void ensureStt();
    };
    const onPause = () => {
      commitUtterance();
    };
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    return () => {
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
    };
  }, [videoId]);

  async function ensureStt() {
    const session = sessionRef.current;
    if (session.socket?.readyState === WebSocket.OPEN || session.socket?.readyState === WebSocket.CONNECTING) return;
    if (session.starting) return;
    const generation = generationRef.current;
    session.starting = startStt(generation).finally(() => {
      sessionRef.current.starting = null;
    });
    await session.starting;
  }

  async function startStt(generation: number) {
    const video = videoRef.current;
    if (!video) return;
    setStatus('Conectando…');

    let token = '';
    try {
      const response = await fetch(`${apiBase}/stt/token`, { method: 'POST' });
      const payload = (await response.json()) as { token?: string; error?: string };
      if (!response.ok || !payload.token) {
        throw new Error(payload.error ?? `El API respondió HTTP ${response.status}`);
      }
      token = payload.token;
    } catch (err: unknown) {
      if (generationRef.current === generation) {
        setStatus(err instanceof Error ? err.message : String(err));
      }
      return;
    }
    if (generationRef.current !== generation) return;

    const socket = new WebSocket(sttSocketUrl(token));
    socket.onmessage = (event) => {
      if (generationRef.current !== generation) return;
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
        closeSocket();
      }
    };
    socket.onerror = () => {
      if (generationRef.current === generation) setStatus('Se cayó la conexión con ElevenLabs.');
    };
    socket.onclose = () => {
      if (sessionRef.current.socket === socket) sessionRef.current.socket = null;
    };

    try {
      await new Promise<void>((resolve, reject) => {
        socket.onopen = () => resolve();
        socket.addEventListener('error', () => reject(new Error('No se pudo abrir el websocket.')), { once: true });
      });
    } catch (err: unknown) {
      socket.close();
      if (generationRef.current === generation) {
        setStatus(err instanceof Error ? err.message : String(err));
      }
      return;
    }
    if (generationRef.current !== generation) {
      socket.close();
      return;
    }

    sessionRef.current.socket = socket;
    const context = sessionRef.current.context ?? new AudioContext();
    sessionRef.current.context = context;
    if (context.state === 'suspended') await context.resume();
    if (!video.dataset.wired) {
      const captured = (video as HTMLVideoElement & { captureStream?: () => MediaStream })
        .captureStream?.()
        .getAudioTracks()[0];
      const source = captured
        ? context.createMediaStreamSource(new MediaStream([captured]))
        : context.createMediaElementSource(video);
      const processor = context.createScriptProcessor(4096, 1, 1);
      const mute = context.createGain();
      mute.gain.value = 0;
      if (!captured) source.connect(context.destination);
      source.connect(processor);
      processor.connect(mute);
      mute.connect(context.destination);
      processor.onaudioprocess = (event) => {
        const current = videoRef.current;
        const liveSocket = sessionRef.current.socket;
        if (!current || current.paused || !liveSocket || liveSocket.readyState !== WebSocket.OPEN) return;
        const channel = event.inputBuffer.getChannelData(0).slice();
        const rate = event.inputBuffer.sampleRate;
        queueMicrotask(() => {
          if (liveSocket.readyState !== WebSocket.OPEN) return;
          const pcm = downsample(channel, rate);
          liveSocket.send(
            JSON.stringify({
              message_type: 'input_audio_chunk',
              audio_base_64: pcm16ToBase64(pcm),
              commit: false,
              sample_rate: TARGET_RATE,
            }),
          );
        });
      };
      video.dataset.wired = '1';
    }

    if (generationRef.current === generation) setStatus('Transcribiendo…');
  }

  async function load(event: FormEvent) {
    event.preventDefault();
    const pasted = url.trim();
    if (!pasted || loading) return;
    stopPlayback();
    setLoading(true);
    setTitle('');
    setVideoId(null);
    commitSentences([]);
    setPartial('');
    transcriptRef.current = emptyTranscript();
    setStatus('Abriendo el video…');
    const generation = generationRef.current;

    try {
      const response = await fetch(`${apiBase}/vod/resolve?url=${encodeURIComponent(pasted)}`);
      const payload = (await response.json().catch(() => null)) as ResolvedVideo | null;
      if (!response.ok || !payload?.videoId || !payload.videoType || !payload.audioType) {
        throw new Error(payload?.error ?? `El API respondió HTTP ${response.status}`);
      }
      const video = videoRef.current;
      if (!video || generationRef.current !== generation) return;

      const playback = playFragmentedMp4(video, {
        videoUrl: `${apiBase}/vod/${payload.videoId}/media?track=video`,
        audioUrl: `${apiBase}/vod/${payload.videoId}/media?track=audio`,
        videoType: payload.videoType,
        audioType: payload.audioType,
        onDone: (truncated) => {
          if (!truncated || generationRef.current !== generation) return;
          setStatus((current) =>
            current.startsWith('Transcribiendo')
              ? `${current} YouTube solo entregó el comienzo.`
              : 'Dale play. YouTube solo entregó el comienzo.',
          );
        },
      });
      playbackRef.current = playback;
      setTitle(payload.title ?? '');
      setVideoId(payload.videoId);
      setStatus('Preparando el video…');
      await playback.ready;
      if (generationRef.current === generation) {
        setStatus((current) =>
          current.includes('comienzo') || current.startsWith('Transcribiendo') ? current : 'Dale play para fact-chequear.',
        );
      }
    } catch (err: unknown) {
      if (generationRef.current === generation) {
        setStatus(err instanceof Error ? err.message : 'No se pudo abrir el video.');
      }
    } finally {
      if (generationRef.current === generation) setLoading(false);
    }
  }

  return (
    <>
      <div className="fc-source">
        <form className="fc-url" onSubmit={(event) => void load(event)}>
          <input
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="Pegá un enlace de YouTube"
            aria-label="URL de YouTube"
          />
          <button type="submit" disabled={loading || !url.trim()}>
            {loading ? 'Cargando…' : 'Cargar'}
          </button>
        </form>
        <video ref={videoRef} className="vod-player" hidden={!videoId} controls playsInline />
        {title ? <p className="fc-video-title">{title}</p> : null}
        {status ? <p className="fc-status">{status}</p> : null}
        <SentenceTranscript
          sentences={sentences}
          partial={partial}
          placeholder={!videoId && !status ? 'El video y la transcripción aparecen acá.' : undefined}
        />
      </div>
      <FactcheckPanel sentences={sentences} />
    </>
  );
}
