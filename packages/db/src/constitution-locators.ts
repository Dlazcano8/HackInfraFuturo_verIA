const UNITS = new Map<string, number>();
const TENS = new Map<string, number>();
const COMPOUNDS = new Map<string, number>();

function addUnit(value: number, forms: string[]) {
  for (const form of forms) UNITS.set(form, value);
}

addUnit(1, ['primer', 'primero', 'primera']);
addUnit(2, ['segundo', 'segunda']);
addUnit(3, ['tercer', 'tercero', 'tercera']);
addUnit(4, ['cuarto', 'cuarta']);
addUnit(5, ['quinto', 'quinta']);
addUnit(6, ['sexto', 'sexta']);
addUnit(7, ['septimo', 'septima']);
addUnit(8, ['octavo', 'octava']);
addUnit(9, ['noveno', 'novena']);

const TEN_STEMS: Array<[number, string]> = [
  [10, 'decim'],
  [20, 'vigesim'],
  [30, 'trigesim'],
  [40, 'cuadragesim'],
  [50, 'quincuagesim'],
];
const UNIT_COMPOUNDS: Array<[number, string, string]> = [
  [1, 'primero', 'primera'],
  [2, 'segundo', 'segunda'],
  [3, 'tercero', 'tercera'],
  [4, 'cuarto', 'cuarta'],
  [5, 'quinto', 'quinta'],
  [6, 'sexto', 'sexta'],
  [7, 'septimo', 'septima'],
  [8, 'octavo', 'octava'],
  [9, 'noveno', 'novena'],
];

for (const [value, stem] of TEN_STEMS) {
  TENS.set(`${stem}o`, value);
  TENS.set(`${stem}a`, value);
  for (const [unit, masculine, feminine] of UNIT_COMPOUNDS) {
    const compound = value + unit;
    if (compound > 59) continue;
    for (const prefix of [`${stem}o`, `${stem}a`]) {
      COMPOUNDS.set(`${prefix}${masculine}`, compound);
      COMPOUNDS.set(`${prefix}${feminine}`, compound);
    }
  }
}

for (const [value, form] of [
  [11, 'undecimo'],
  [11, 'undecima'],
  [12, 'duodecimo'],
  [12, 'duodecima'],
  [19, 'decimonono'],
  [19, 'decimonona'],
  [19, 'decimonoveno'],
  [19, 'decimonovena'],
] as const) {
  COMPOUNDS.set(form, value);
}

function fold(value: string): string[] {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\bn[º°]/g, ' numero ')
    .replace(/\bnro\b/g, ' numero ')
    .replace(/[º°]/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function readOrdinal(tokens: string[], index: number): { value: number; consumed: number } | null {
  const token = tokens[index];
  if (!token) return null;
  if (/^\d{1,3}$/.test(token)) {
    const value = Number(token);
    return value >= 1 && value <= 161 ? { value, consumed: 1 } : null;
  }
  const compound = COMPOUNDS.get(token);
  if (compound) return { value: compound, consumed: 1 };
  const ten = TENS.get(token);
  const next = UNITS.get(tokens[index + 1] ?? '');
  if (ten && next && next < 10) return { value: ten + next, consumed: 2 };
  if (ten) return { value: ten, consumed: 1 };
  const unit = UNITS.get(token);
  if (unit) return { value: unit, consumed: 1 };
  return null;
}

function isTransitory(token: string | undefined): boolean {
  return token === 'transitoria' || token === 'transitorias' || token === 'transitorio' || token === 'transitorios';
}

function articleIds(article: number, numeral: number | null, bis: boolean): string[] {
  if (article < 1 || article > 161) return [];
  if (article === 19 && numeral == null && !bis) {
    return Array.from({ length: 26 }, (_, index) => `cpr-art-19-${index + 1}`);
  }
  if (bis) return [`cpr-art-${article}-bis`];
  if (numeral == null) return [`cpr-art-${article}`];
  if (numeral < 1 || numeral > 26) return [];
  return [`cpr-art-${article}-${numeral}`];
}

function transitoryId(value: number): string[] {
  if (value < 1 || value > 56) return [];
  return [`cpr-dt-${String(value).padStart(2, '0')}`];
}

const INDEXED_LAWS = new Map<string, string>([
  ['21561', 'ley-21561'],
  ['20880', 'ley-20880'],
  ['20285', 'ley-20285'],
  ['18603', 'ley-18603'],
]);

const LAW_WORD_SLUGS = new Map<number, string>([
  [1, 'primero'],
  [2, 'segundo'],
  [3, 'tercero'],
  [4, 'cuarto'],
  [5, 'quinto'],
  [6, 'sexto'],
  [7, 'septimo'],
  [8, 'octavo'],
  [9, 'noveno'],
  [10, 'decimo'],
  [11, 'undecimo'],
]);

function indexedLaw(tokens: string[]): string | null {
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]!;
    const direct = INDEXED_LAWS.get(token);
    if (direct) return direct;
    const next = tokens[index + 1];
    if (/^\d{2}$/.test(token) && next && /^\d{3}$/.test(next)) {
      const compact = INDEXED_LAWS.get(`${token}${next}`);
      if (compact) return compact;
    }
  }
  return null;
}

function lawArticleIds(
  law: string,
  value: number,
  fromWord: boolean,
  bis: boolean,
  transitory: boolean,
): string[] {
  if (value < 1 || value > 200) return [];
  if (transitory) return [`${law}-dt-${String(value).padStart(2, '0')}`];
  const ids = [bis ? `${law}-art-${value}-bis` : `${law}-art-${value}`];
  const slug = fromWord ? LAW_WORD_SLUGS.get(value) : undefined;
  if (slug) ids.push(`${law}-art-${slug}`);
  return ids;
}

/** Source ids for a constitution or indexed-law article named in the query. */
export function constitutionSourceIds(query: string): string[] {
  const tokens = fold(query);
  const law = indexedLaw(tokens);
  const ids: string[] = [];
  const seen = new Set<string>();
  const push = (next: string[]) => {
    for (const id of next) {
      if (seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
  };

  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]!;
    if (law && (token === 'articulo' || token === 'articulos' || token === 'art') && tokens[index + 1] === 'transitorio') {
      push([`${law}-dt-transitorio`]);
      continue;
    }
    if ((token === 'disposicion' || token === 'disposiciones') && isTransitory(tokens[index + 1])) {
      const ordinal = readOrdinal(tokens, index + 2);
      if (ordinal) push(law ? lawArticleIds(law, ordinal.value, true, false, true) : transitoryId(ordinal.value));
      continue;
    }
    if (token === 'articulo' || token === 'articulos' || token === 'art') {
      const ordinal = readOrdinal(tokens, index + 1);
      if (!ordinal) continue;
      const fromWord = !/^\d+$/.test(tokens[index + 1] ?? '');
      let cursor = index + 1 + ordinal.consumed;
      const bis = tokens[cursor] === 'bis';
      if (bis) cursor += 1;
      if (isTransitory(tokens[cursor])) {
        if (law) push(lawArticleIds(law, ordinal.value, fromWord, bis, true));
        continue;
      }
      let numeral: number | null = null;
      if (tokens[cursor] === 'numero' || (tokens[cursor] === 'n' && /^\d{1,2}$/.test(tokens[cursor + 1] ?? ''))) {
        const sub = readOrdinal(tokens, cursor + 1);
        if (sub) numeral = sub.value;
      }
      push(law ? lawArticleIds(law, ordinal.value, fromWord, bis, false) : articleIds(ordinal.value, numeral, bis));
      continue;
    }
    const ordinal = readOrdinal(tokens, index);
    if (!ordinal) continue;
    const fromWord = !/^\d+$/.test(token);
    const after = tokens[index + ordinal.consumed];
    if (after === 'articulo' || after === 'articulos' || after === 'art') {
      const qualifier = tokens[index + ordinal.consumed + 1];
      if (law) {
        push(lawArticleIds(law, ordinal.value, fromWord, qualifier === 'bis', isTransitory(qualifier)));
      } else if (qualifier === 'bis') push(articleIds(ordinal.value, null, true));
      else if (!isTransitory(qualifier)) push(articleIds(ordinal.value, null, false));
      continue;
    }
    if ((after === 'disposicion' || after === 'disposiciones') && isTransitory(tokens[index + ordinal.consumed + 1])) {
      push(law ? lawArticleIds(law, ordinal.value, true, false, true) : transitoryId(ordinal.value));
    }
  }
  return ids;
}
