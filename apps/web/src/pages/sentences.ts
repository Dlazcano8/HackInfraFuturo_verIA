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

export function notePartial(
  state: LiveTranscript,
  text: string,
): { state: LiveTranscript; fresh: string[] } {
  const trimmed = text.trim();
  if (!trimmed) return { fresh: [], state: { ...state, partial: '' } };
  if (state.committed && (trimmed === state.committed || state.committed.startsWith(trimmed))) {
    return { fresh: [], state: { ...state, partial: '' } };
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
  const fresh = extended ? base.held.filter((sentence) => !base.segment.includes(sentence)) : [];
  const held = scanned.ready.filter((sentence) => !fresh.includes(sentence));
  const visible = [...base.segment, ...fresh];

  return {
    fresh,
    state: {
      lines: [...base.lines, ...fresh],
      partial: remainderAfter(source, visible),
      segment: visible,
      held,
      committed: '',
    },
  };
}

export function noteCommit(
  state: LiveTranscript,
  text: string,
): { state: LiveTranscript; fresh: string[] } {
  const fresh = splitSentences(text).filter((sentence) => !state.segment.includes(sentence));
  return {
    fresh,
    state: {
      lines: [...state.lines, ...fresh],
      partial: '',
      segment: [],
      held: [],
      committed: text.trim(),
    },
  };
}
