export type AppendUnit = { kind: 'init' | 'media'; data: Uint8Array };

type BoxParser = {
  pending: Uint8Array;
  init: Uint8Array[];
  moof: Uint8Array | null;
  initSent: boolean;
};

export function createBoxParser(): BoxParser {
  return { pending: new Uint8Array(), init: [], moof: null, initSent: false };
}

function concat(parts: Uint8Array[]): Uint8Array {
  const size = parts.reduce((total, part) => total + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) << 24) |
    ((bytes[offset + 1] ?? 0) << 16) |
    ((bytes[offset + 2] ?? 0) << 8) |
    (bytes[offset + 3] ?? 0)
  ) >>> 0;
}

function boxType(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset + 4] ?? 0,
    bytes[offset + 5] ?? 0,
    bytes[offset + 6] ?? 0,
    bytes[offset + 7] ?? 0,
  );
}

/**
 * YouTube entrega mp4 fragmentado (ftyp + moov + moof/mdat).
 * Cada llamada devuelve los segmentos completos que ya se pueden anexar.
 */
export function pushBytes(parser: BoxParser, chunk: Uint8Array, done = false): AppendUnit[] {
  parser.pending = chunk.length ? concat([parser.pending, chunk]) : parser.pending;
  const units: AppendUnit[] = [];
  let offset = 0;
  const bytes = parser.pending;

  while (offset + 8 <= bytes.length) {
    let size = readU32(bytes, offset);
    let header = 8;
    if (size === 1) {
      if (offset + 16 > bytes.length) break;
      const high = readU32(bytes, offset + 8);
      const low = readU32(bytes, offset + 12);
      size = high * 0x100000000 + low;
      header = 16;
    }
    if (size === 0) {
      if (!done) break;
      size = bytes.length - offset;
    }
    if (size < header || offset + size > bytes.length) break;

    const type = boxType(bytes, offset);
    const data = bytes.slice(offset, offset + size);
    offset += size;
    if (type === 'ftyp' || type === 'moov') parser.init.push(data);
    else if (type === 'moof') parser.moof = data;
    else if (type === 'mdat' && parser.moof) {
      if (!parser.initSent) {
        if (parser.init.length === 0) continue;
        units.push({ kind: 'init', data: concat(parser.init) });
        parser.initSent = true;
      }
      units.push({ kind: 'media', data: concat([parser.moof, data]) });
      parser.moof = null;
    }
  }

  parser.pending = bytes.slice(offset);
  return units;
}

function appendBuffer(buffer: SourceBuffer, data: Uint8Array): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      buffer.removeEventListener('updateend', onEnd);
      buffer.removeEventListener('error', onError);
    };
    const onEnd = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('No se pudo armar el video.'));
    };
    buffer.addEventListener('updateend', onEnd);
    buffer.addEventListener('error', onError);
    const copy = new ArrayBuffer(data.byteLength);
    new Uint8Array(copy).set(data);
    try {
      buffer.appendBuffer(copy);
    } catch (err) {
      cleanup();
      reject(err instanceof Error ? err : new Error('No se pudo armar el video.'));
    }
  });
}

export type FragmentedPlayback = {
  ready: Promise<void>;
  stop: () => void;
};

export function playFragmentedMp4(
  video: HTMLVideoElement,
  input: {
    videoUrl: string;
    audioUrl: string;
    videoType: string;
    audioType: string;
    onDone?: (truncated: boolean) => void;
  },
): FragmentedPlayback {
  const controller = new AbortController();
  let objectUrl = '';
  let stopped = false;

  let settled = false;
  const ready = new Promise<void>((resolve, reject) => {
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      reject(err instanceof Error ? err : new Error('No se pudo preparar el video.'));
    };
    const media = new MediaSource();
    objectUrl = URL.createObjectURL(media);
    video.src = objectUrl;

    media.addEventListener(
      'sourceopen',
      () => {
        void (async () => {
          try {
            const videoBuffer = media.addSourceBuffer(input.videoType);
            const audioBuffer = media.addSourceBuffer(input.audioType);
            let tail = Promise.resolve();
            let truncated = false;
            const enqueue = (buffer: SourceBuffer, data: Uint8Array) => {
              const run = tail.then(() => appendBuffer(buffer, data));
              tail = run.then(
                () => undefined,
                () => undefined,
              );
              return run;
            };

            let pending = 2;
            const chunkBytes = 1024 * 1024;
            const pump = async (url: string, buffer: SourceBuffer) => {
              const parser = createBoxParser();
              let sawMedia = false;
              let start = 0;
              let total = Number.POSITIVE_INFINITY;
              while (start < total && !stopped) {
                const end = start + chunkBytes - 1;
                const response = await fetch(url, {
                  signal: controller.signal,
                  headers: { Range: `bytes=${start}-${Number.isFinite(total) ? Math.min(end, total - 1) : end}` },
                });
                if (response.status === 403 || response.status === 416 || response.status === 502) {
                  truncated = true;
                  return;
                }
                if (response.status !== 206 && response.status !== 200) {
                  throw new Error('No se pudo leer el video.');
                }
                const totalMatch = response.headers.get('content-range')?.match(/\/(\d+)\s*$/);
                if (totalMatch?.[1]) total = Number(totalMatch[1]);
                const bytes = new Uint8Array(await response.arrayBuffer());
                if (bytes.length === 0) break;
                start += bytes.length;
                const done = response.status === 200 || start >= total;
                const units = pushBytes(parser, bytes, done);
                for (const unit of units) {
                  if (stopped) return;
                  await enqueue(buffer, unit.data);
                  if (unit.kind === 'media' && !sawMedia) {
                    sawMedia = true;
                    pending -= 1;
                    if (pending === 0) finish();
                  }
                }
                if (done) return;
              }
            };

            await Promise.all([pump(input.videoUrl, videoBuffer), pump(input.audioUrl, audioBuffer)]);
            if (!stopped && media.readyState === 'open') {
              try {
                media.endOfStream();
              } catch {
                // El stream ya se cerró al cambiar de video.
              }
            }
            if (pending > 0) fail(new Error('El video no trae audio reproducible.'));
            else {
              finish();
              input.onDone?.(truncated);
            }
          } catch (err) {
            if (controller.signal.aborted || stopped) finish();
            else fail(err);
          }
        })();
      },
      { once: true },
    );
  });

  return {
    ready,
    stop: () => {
      stopped = true;
      controller.abort();
      video.pause();
      video.removeAttribute('src');
      video.load();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = '';
    },
  };
}
