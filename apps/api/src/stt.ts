const TOKEN_URL = 'https://api.elevenlabs.io/v1/single-use-token/realtime_scribe';

/**
 * Scribe v3 Live cierra el fragmento cuando predice que la frase terminó,
 * no en cada pausa breve. El silencio de 1.5 s queda como respaldo.
 */
export const STT_MODEL_ID = 'scribe_v3_live';
export const STT_COMMIT_STRATEGY = 'turn_prediction';
export const STT_VAD_SILENCE_SECS = '1.5';
export const STT_AUDIO_FORMAT = 'pcm_16000';
export const STT_SAMPLE_RATE = 16_000;

export function elevenLabsApiKey(env: { ELEVENLABS_API_KEY?: string }): string | undefined {
  const apiKey = env.ELEVENLABS_API_KEY?.trim();
  return apiKey || undefined;
}

export function buildSttTokenRequest(apiKey: string): { url: string; init: RequestInit } {
  return {
    url: TOKEN_URL,
    init: {
      method: 'POST',
      headers: { 'xi-api-key': apiKey },
    },
  };
}

export function sttSocketUrl(token: string): string {
  const params = new URLSearchParams({
    model_id: STT_MODEL_ID,
    token,
    audio_format: STT_AUDIO_FORMAT,
    commit_strategy: STT_COMMIT_STRATEGY,
    vad_silence_threshold_secs: STT_VAD_SILENCE_SECS,
    language_code: 'es',
  });
  return `wss://api.elevenlabs.io/v1/speech-to-text/realtime?${params.toString()}`;
}

export type SttTokenResult = { ok: true; token: string } | { ok: false; error: string };

export async function requestSttToken(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SttTokenResult> {
  const request = buildSttTokenRequest(apiKey);
  let upstream: Response;
  try {
    upstream = await fetchImpl(request.url, request.init);
  } catch {
    return { ok: false, error: 'No se pudo contactar a ElevenLabs.' };
  }

  const raw = await upstream.text().catch(() => '');
  const detail = raw.replaceAll(apiKey, '[redacted]').replace(/\s+/g, ' ').trim().slice(0, 300);

  if (!upstream.ok) {
    return {
      ok: false,
      error: detail
        ? `ElevenLabs no entregó un token (${upstream.status}): ${detail}`
        : `ElevenLabs no entregó un token (${upstream.status}).`,
    };
  }

  let token = '';
  try {
    const parsed = JSON.parse(raw) as { token?: unknown };
    token = typeof parsed.token === 'string' ? parsed.token : '';
  } catch {
    token = '';
  }
  if (!token) {
    return { ok: false, error: 'ElevenLabs respondió sin token.' };
  }
  return { ok: true, token };
}
