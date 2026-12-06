const ABBREVIATIONS = new Set([
  'sr',
  'sra',
  'srta',
  'dr',
  'dra',
  'ud',
  'uds',
  'art',
  'n',
  'no',
  'ee',
  'uu',
  'etc',
]);

type ScannedLine = { ready: string[]; rest: string };

function scanLine(line: string): ScannedLine {
  const normalized = line.replace(/[ \t]+/g, ' ').trim();
  if (!normalized) return { ready: [], rest: '' };

  const ready: string[] = [];
  let start = 0;
  for (let i = 0; i < normalized.length; i += 1) {
    const char = normalized[i];
    if (char !== '.' && char !== '!' && char !== '?' && char !== '…') continue;
    const previous = normalized.slice(start, i).trim().split(' ').at(-1) ?? '';
    const word = previous.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
    if (char === '.' && ABBREVIATIONS.has(word)) continue;
    const after = normalized.slice(i + 1);
    if (after.length > 0 && !/^\s/u.test(after)) continue;
    const sentence = normalized.slice(start, i + 1).trim();
    if (sentence) ready.push(sentence);
    start = i + 1;
    while (normalized[start] === ' ') start += 1;
    i = start - 1;
  }
  return { ready, rest: normalized.slice(start).trim() };
}

/** Parte un fragmento ya cerrado en oraciones, sin cortar abreviaturas como «Sr.». */
export function splitSentences(text: string): string[] {
  return text.split(/\n/).flatMap((line) => {
    const scanned = scanLine(line);
    return scanned.rest ? [...scanned.ready, scanned.rest] : scanned.ready;
  });
}

/**
 * Oraciones ya cerradas por punto o salto de línea. El resto sigue en vivo
 * y no se evalúa hasta que cierre.
 */
export function readySentences(text: string): ScannedLine {
  const lines = text.split(/\n/);
  const ready: string[] = [];
  for (const line of lines.slice(0, -1)) {
    const scanned = scanLine(line);
    ready.push(...scanned.ready);
    if (scanned.rest) ready.push(scanned.rest);
  }
  const tail = scanLine(lines.at(-1) ?? '');
  return { ready: [...ready, ...tail.ready], rest: tail.rest };
}

export type LiveTranscript = {
  lines: string[];
  partial: string;
  segment: string[];
  held: string[];
  committed: string;
};

export type TranscriptUpdate = {
  state: LiveTranscript;
  fresh: string[];
  revised: { index: number; text: string }[];
  removed: number[];
};

function sentencePrefix(sentences: string[]): string {
  return sentences.join(' ');
}

function startsWithSentences(text: string, sentences: string[]): boolean {
  if (sentences.length === 0) return true;
  const prefix = sentencePrefix(sentences);
  return text === prefix || text.startsWith(`${prefix} `);
}

function remainderAfter(text: string, sentences: string[]): string {
  if (sentences.length === 0 || !startsWithSentences(text, sentences)) return text.trim();
  const prefix = sentencePrefix(sentences);
  return text.startsWith(`${prefix} `) ? text.slice(prefix.length).trim() : '';
}

export function sameSpokenWords(left: string, right: string): boolean {
  return spokenWords(left) === spokenWords(right);
}

function spokenWords(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function wordCount(words: string): number {
  return words ? words.split(' ').length : 0;
}

function isWordPrefix(longer: string, shorter: string): boolean {
  return longer === shorter || longer.startsWith(`${shorter} `);
}

function isWordSuffix(longer: string, shorter: string): boolean {
  return longer === shorter || longer.endsWith(` ${shorter}`);
}

const emptyUpdate = { fresh: [] as string[], revised: [] as { index: number; text: string }[], removed: [] as number[] };

/**
 * El reconocedor repite la misma frase con otra coma, o la parte en un punto
 * y después la vuelve a mandar entera. Una frase nueva que solo cambia
 * puntuación reemplaza la anterior. Si alarga un corte prematuro y se traga
 * el resto, queda una sola línea.
 */
function absorb(lines: string[], incoming: string[]): Omit<TranscriptUpdate, 'state'> & { lines: string[] } {
  const texts = [...lines];
  const tomb = new Set<number>();
  const revised = new Map<number, string>();
  const fresh: string[] = [];
  const start = Math.max(0, texts.length - 6);
  const shown = (index: number) => revised.get(index) ?? texts[index] ?? '';

  for (const sentence of incoming) {
    const incomingWords = spokenWords(sentence);
    const incomingCount = wordCount(incomingWords);
    if (!incomingWords) continue;

    let covered = false;
    for (let index = texts.length - 1; index >= start; index -= 1) {
      if (tomb.has(index)) continue;
      const existing = spokenWords(shown(index));
      if (!existing) continue;
      const same = existing === incomingWords;
      const fragment =
        incomingCount >= 3 && (isWordPrefix(existing, incomingWords) || isWordSuffix(existing, incomingWords));
      if (!same && !fragment) continue;
      if (same && shown(index) !== sentence) revised.set(index, sentence);
      covered = true;
      break;
    }
    if (covered) continue;

    const superseded: number[] = [];
    for (let index = texts.length - 1; index >= start; index -= 1) {
      if (tomb.has(index)) continue;
      const existing = spokenWords(shown(index));
      if (wordCount(existing) < 3) continue;
      if (isWordPrefix(incomingWords, existing) || isWordSuffix(incomingWords, existing)) superseded.push(index);
    }
    if (superseded.length > 0) {
      const keep = Math.min(...superseded);
      revised.set(keep, sentence);
      for (const index of superseded) {
        if (index === keep) continue;
        tomb.add(index);
        revised.delete(index);
      }
      continue;
    }

    fresh.push(sentence);
  }

  const next: string[] = [];
  for (let index = 0; index < texts.length; index += 1) {
    if (tomb.has(index)) continue;
    next.push(shown(index));
  }
  return {
    lines: [...next, ...fresh],
    fresh,
    revised: [...revised].map(([index, text]) => ({ index, text })),
    removed: [...tomb].sort((left, right) => left - right),
  };
}

function retarget(segment: string[], lines: string[], absorbed: ReturnType<typeof absorb>): string[] {
  const removed = new Set(absorbed.removed.map((index) => spokenWords(lines[index] ?? '')));
  const revised = new Map(absorbed.revised.map((item) => [spokenWords(lines[item.index] ?? ''), item.text]));
  return segment.flatMap((sentence) => {
    const key = spokenWords(sentence);
    if (!key || removed.has(key)) return [];
    return [revised.get(key) ?? sentence];
  });
}

function uniqueWords(sentences: string[]): string[] {
  const seen = new Set<string>();
  const next: string[] = [];
  for (const sentence of sentences) {
    const key = spokenWords(sentence);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    next.push(sentence);
  }
  return next;
}

export function notePartial(state: LiveTranscript, text: string): TranscriptUpdate {
  const trimmed = text.trim();
  if (!trimmed) return { ...emptyUpdate, state: { ...state, partial: '' } };
  if (state.committed && (trimmed === state.committed || state.committed.startsWith(trimmed))) {
    return { ...emptyUpdate, state: { ...state, partial: '' } };
  }

  const opening = Boolean(state.committed);
  const base: LiveTranscript = opening ? { ...state, committed: '', segment: [], held: [] } : state;
  const source =
    state.committed && trimmed.startsWith(state.committed)
      ? trimmed.slice(state.committed.length).trim()
      : trimmed;
  const pending = remainderAfter(source, base.segment);
  const scanned = readySentences(pending);
  const extended =
    base.held.length > 0 &&
    startsWithSentences(pending, base.held) &&
    pending.length > sentencePrefix(base.held).length;
  const candidate = extended ? base.held.filter((sentence) => !base.segment.includes(sentence)) : [];
  const absorbed = absorb(base.lines, candidate);
  const recognized = candidate.filter(
    (sentence) => absorbed.fresh.includes(sentence) || absorbed.revised.some((item) => item.text === sentence),
  );
  const segment = uniqueWords([...retarget(base.segment, base.lines, absorbed), ...recognized]);
  const held = scanned.ready.filter((sentence) => !segment.some((item) => spokenWords(item) === spokenWords(sentence)));

  return {
    fresh: absorbed.fresh,
    revised: absorbed.revised,
    removed: absorbed.removed,
    state: {
      lines: absorbed.lines,
      partial: remainderAfter(source, segment),
      segment,
      held,
      committed: '',
    },
  };
}

export function noteCommit(state: LiveTranscript, text: string): TranscriptUpdate {
  const candidate = splitSentences(text).filter((sentence) => !state.segment.includes(sentence));
  const absorbed = absorb(state.lines, candidate);
  return {
    fresh: absorbed.fresh,
    revised: absorbed.revised,
    removed: absorbed.removed,
    state: {
      lines: absorbed.lines,
      partial: '',
      segment: [],
      held: [],
      committed: text.trim(),
    },
  };
}
