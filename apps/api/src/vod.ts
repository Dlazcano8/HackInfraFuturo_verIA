import { Innertube } from 'youtubei.js';

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const TARGET_HEIGHT = 360;

export class VodError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'VodError';
    this.status = status;
  }
}

export type VodTrack = {
  url: string;
  contentType: string;
};

export type VodSource = {
  videoId: string;
  title: string;
  durationSec: number;
  video: VodTrack;
  audio: VodTrack;
};

export type VodFormat = {
  mimeType: string;
  height?: number;
  bitrate?: number;
  durationMs?: number;
  hasAudio: boolean;
  hasVideo: boolean;
  url?: string;
};

export function youtubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (VIDEO_ID.test(trimmed)) return trimmed;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  const host = url.hostname.replace(/^www\./, '');
  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0] ?? '';
    return VIDEO_ID.test(id) ? id : null;
  }

  if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtube-nocookie.com'
  ) {
    const fromQuery = url.searchParams.get('v');
    if (fromQuery && VIDEO_ID.test(fromQuery)) return fromQuery;
    const match = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/);
    return match?.[1] ?? null;
  }

  return null;
}

export function isYouTubeMediaUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      (url.hostname === 'googlevideo.com' || url.hostname.endsWith('.googlevideo.com'))
    );
  } catch {
    return false;
  }
}

/**
 * YouTube ya no publica un mp4 con audio y video juntos.
 * Se elige un video AVC cerca de 360p y el audio AAC más nítido.
 * El mime conserva el codec: el navegador arma esos mp4 fragmentados.
 */
export function pickVodTracks(
  formats: VodFormat[],
): { video: VodTrack; audio: VodTrack; durationSec: number } | null {
  const videos = formats.filter(
    (format) =>
      format.hasVideo &&
      !format.hasAudio &&
      Boolean(format.url) &&
      format.mimeType.includes('video/mp4') &&
      format.mimeType.includes('avc1'),
  );
  const audios = formats.filter(
    (format) =>
      format.hasAudio && !format.hasVideo && Boolean(format.url) && format.mimeType.includes('audio/mp4'),
  );
  const video = videos.sort((a, b) => {
    const distance = Math.abs((a.height ?? 0) - TARGET_HEIGHT) - Math.abs((b.height ?? 0) - TARGET_HEIGHT);
    if (distance !== 0) return distance;
    return (b.height ?? 0) - (a.height ?? 0);
  })[0];
  const audio = audios.sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))[0];
  if (!video?.url || !audio?.url) return null;
  const durationMs = video.durationMs ?? audio.durationMs ?? 0;
  return {
    video: { url: video.url, contentType: video.mimeType.split(';').slice(0, 2).join(';').trim() },
    audio: { url: audio.url, contentType: audio.mimeType.split(';').slice(0, 2).join(';').trim() },
    durationSec: Number.isFinite(durationMs) ? Math.max(0, Math.round(durationMs / 1000)) : 0,
  };
}

export function assertPlayableSource(source: VodSource): void {
  if (!isYouTubeMediaUrl(source.video.url) || !isYouTubeMediaUrl(source.audio.url)) {
    throw new VodError('El stream del video no es válido.', 502);
  }
}

let client: Promise<Innertube> | null = null;

function youtubeClient(): Promise<Innertube> {
  if (!client) {
    client = Innertube.create({ generate_session_locally: true }).catch((err: unknown) => {
      client = null;
      throw err;
    });
  }
  return client;
}

export async function lookupYouTubeVod(videoId: string): Promise<VodSource> {
  if (!VIDEO_ID.test(videoId)) {
    throw new VodError('Esa URL de YouTube no es válida.', 400);
  }

  let info: Awaited<ReturnType<Innertube['getBasicInfo']>>;
  try {
    const youtube = await youtubeClient();
    info = await youtube.getBasicInfo(videoId, { client: 'IOS' });
  } catch (err) {
    if (err instanceof VodError) throw err;
    const message = err instanceof Error ? err.message : '';
    if (/unavailable|private|not found/i.test(message)) {
      throw new VodError('Ese video no está disponible.', 404);
    }
    throw new VodError('No se pudo abrir el video de YouTube.', 502);
  }

  if (info.basic_info.is_live || info.basic_info.is_upcoming) {
    throw new VodError('Este enlace es una transmisión en vivo. El VOD feed reproduce videos ya publicados.', 400);
  }

  const status = info.playability_status?.status;
  if (status && status !== 'OK') {
    throw new VodError(info.playability_status?.reason || 'Este video no se puede reproducir.', 404);
  }

  const formats = [...(info.streaming_data?.formats ?? []), ...(info.streaming_data?.adaptive_formats ?? [])];
  const picked = pickVodTracks(
    formats.map((format) => ({
      mimeType: format.mime_type,
      height: format.height,
      bitrate: format.bitrate,
      durationMs: format.approx_duration_ms,
      hasAudio: format.has_audio,
      hasVideo: format.has_video,
      url: format.url,
    })),
  );
  if (!picked) {
    throw new VodError('Este video no tiene un stream reproducible.', 404);
  }

  const source: VodSource = {
    videoId,
    title: info.basic_info.title?.trim() || videoId,
    durationSec: picked.durationSec,
    video: picked.video,
    audio: picked.audio,
  };
  assertPlayableSource(source);
  return source;
}
