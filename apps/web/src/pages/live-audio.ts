export const TARGET_RATE = 16_000;

export function downsample(input: Float32Array, fromRate: number): Int16Array {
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

export function pcm16ToBase64(samples: Int16Array): string {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i] ?? 0);
  return btoa(binary);
}

export function sttSocketUrl(token: string): string {
  const params = new URLSearchParams({
    model_id: 'scribe_v3_live',
    token,
    audio_format: 'pcm_16000',
    commit_strategy: 'turn_prediction',
    vad_silence_threshold_secs: '1.5',
    language_code: 'es',
  });
  return `wss://api.elevenlabs.io/v1/speech-to-text/realtime?${params.toString()}`;
}
