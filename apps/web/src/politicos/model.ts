import { PROGRAM_EMPHASES, isProgramEmphasis, type ProgramEmphasis } from '@veria/shared';

export type PoliticianRol = 'presidente' | 'ministro' | 'diputado' | 'senador';

export type Politician = {
  id: string;
  nombre: string;
  label: string;
  surname: string;
  rol: PoliticianRol;
  cargo: string;
  cargoShort: string;
  partyCode: string;
  partyName: string;
  partyLogo?: string;
  emphasis: ProgramEmphasis | null;
  color: string;
  foto?: string;
  distrito?: string;
  circunscripcion?: string;
  region?: string;
  nacimiento?: string;
  sexo?: string;
  periodo?: string;
  comite?: string;
  ficha?: string;
  nota?: string;
  subrogante: boolean;
  blurb: string;
};

export type PartyChip = {
  code: string;
  name: string;
  logo?: string;
  color: string;
  emphasis: ProgramEmphasis | null;
  count: number;
};

export type EmphasisShare = {
  key: string;
  label: string;
  hint: string;
  color: string;
  count: number;
  pct: number;
};

const INDEPENDENT_SHARE = {
  key: 'independiente',
  label: 'Independientes',
  hint: 'Sin partido en la nómina',
  color: '#8e9893',
};

export type Roster = {
  president: Politician | null;
  ministers: Politician[];
  deputies: Politician[];
  senators: Politician[];
  byId: Map<string, Politician>;
};

const PARTICLES = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e', 'le', 'von', 'van']);

const BLOC = ['PC', 'FA', 'FRVS', 'PS', 'PPD', 'PR', 'PL', 'PAH', 'DC', 'DEM', 'PDG', 'EVOP', 'RN', 'UDI', 'PREP', 'PNL', 'PCCH', 'IND'];

const PARTY_COLOR: Record<string, string> = {
  PREP: '#163a70',
  UDI: '#0a3d91',
  RN: '#1aa3d8',
  EVOP: '#e4572e',
  PS: '#d11f2f',
  PPD: '#6a3a8a',
  PC: '#b01020',
  FA: '#0e8f86',
  DC: '#4aa3df',
  PL: '#e39b12',
  PDG: '#1b9aaa',
  PNL: '#222222',
  DEM: '#5c6b73',
  PR: '#c0392b',
  FRVS: '#2e7d32',
  PAH: '#7b1fa2',
  PCCH: '#1565c0',
  IND: '#9aa0a6',
};

const MINISTRY_RANK = [
  'organ-min-interior',
  'organ-min-seguridad',
  'organ-min-relaciones-exteriores',
  'organ-min-defensa',
  'organ-min-hacienda',
  'organ-min-segpres',
  'organ-min-segegob',
  'organ-min-economia',
  'organ-min-desarrollo-social',
  'organ-min-educacion',
  'organ-min-justicia',
  'organ-min-trabajo',
  'organ-min-obras-publicas',
  'organ-min-transportes',
  'organ-min-salud',
  'organ-min-vivienda',
  'organ-min-agricultura',
  'organ-min-mineria',
  'organ-min-bienes-nacionales',
  'organ-min-energia',
  'organ-min-medio-ambiente',
  'organ-min-deporte',
  'organ-min-mujer',
  'organ-min-culturas',
  'organ-min-ciencia',
];

const MINISTRY_SHORT: Record<string, string> = {
  'organ-min-interior': 'Interior',
  'organ-min-seguridad': 'Seguridad',
  'organ-min-relaciones-exteriores': 'RR.EE.',
  'organ-min-defensa': 'Defensa',
  'organ-min-hacienda': 'Hacienda',
  'organ-min-segpres': 'Segpres',
  'organ-min-segegob': 'Segegob',
  'organ-min-economia': 'Economía',
  'organ-min-desarrollo-social': 'Desarrollo Social',
  'organ-min-educacion': 'Educación',
  'organ-min-justicia': 'Justicia',
  'organ-min-trabajo': 'Trabajo',
  'organ-min-obras-publicas': 'Obras Públicas',
  'organ-min-transportes': 'Transportes',
  'organ-min-salud': 'Salud',
  'organ-min-vivienda': 'Vivienda',
  'organ-min-agricultura': 'Agricultura',
  'organ-min-mineria': 'Minería',
  'organ-min-bienes-nacionales': 'Bienes Nacionales',
  'organ-min-energia': 'Energía',
  'organ-min-medio-ambiente': 'Medio Ambiente',
  'organ-min-deporte': 'Deporte',
  'organ-min-mujer': 'Mujer',
  'organ-min-culturas': 'Culturas',
  'organ-min-ciencia': 'Ciencia',
};

const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

const apiBase = (import.meta.env.VITE_API_URL ?? 'http://localhost:3001').replace(/\/$/, '');

export function labelName(nombre: string): string {
  const parts = nombre.trim().split(/\s+/);
  if (parts.length <= 2) return nombre.trim();
  let maternalStart = parts.length - 1;
  while (maternalStart > 1 && PARTICLES.has((parts[maternalStart - 1] ?? '').toLowerCase())) {
    maternalStart -= 1;
  }
  let paternalStart = maternalStart - 1;
  while (paternalStart > 0 && PARTICLES.has((parts[paternalStart - 1] ?? '').toLowerCase())) {
    paternalStart -= 1;
  }
  const paternal = parts.slice(paternalStart, maternalStart).join(' ');
  return `${parts[0]} ${paternal}`.trim();
}

export function surname(nombre: string): string {
  const paternal = labelName(nombre).split(/\s+/).slice(1);
  const words = paternal.filter((part) => !PARTICLES.has(part.toLowerCase()));
  return words.join(' ') || paternal.join(' ') || nombre.trim();
}

export function partyChips(people: Politician[]): PartyChip[] {
  const grouped = new Map<string, PartyChip>();
  for (const person of people) {
    const current = grouped.get(person.partyCode);
    if (current) {
      current.count += 1;
      continue;
    }
    grouped.set(person.partyCode, {
      code: person.partyCode,
      name: person.partyName,
      logo: person.partyLogo,
      color: person.color,
      emphasis: person.emphasis,
      count: 1,
    });
  }
  return [...grouped.values()].sort(
    (a, b) =>
      emphasisRank(a.emphasis) - emphasisRank(b.emphasis) ||
      b.count - a.count ||
      a.name.localeCompare(b.name, 'es'),
  );
}

function emphasisRank(emphasis: ProgramEmphasis | null): number {
  if (!emphasis) return PROGRAM_EMPHASES.length;
  const index = PROGRAM_EMPHASES.findIndex((item) => item.key === emphasis);
  return index < 0 ? PROGRAM_EMPHASES.length : index;
}

export function emphasisOf(emphasis: ProgramEmphasis | null) {
  return PROGRAM_EMPHASES.find((item) => item.key === emphasis) ?? null;
}

/** Percentages of people in each emphasis, plus Independientes. Integers that sum to 100. */
export function emphasisShare(people: Politician[]): EmphasisShare[] {
  const counts = new Map<string, number>();
  for (const person of people) {
    const key = person.emphasis ?? INDEPENDENT_SHARE.key;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const bands = [
    ...PROGRAM_EMPHASES.map((item) => ({
      key: item.key,
      label: item.label,
      hint: item.hint,
      color: item.color,
    })),
    INDEPENDENT_SHARE,
  ];
  const present = bands
    .map((band) => ({ ...band, count: counts.get(band.key) ?? 0 }))
    .filter((band) => band.count > 0);
  const total = present.reduce((sum, band) => sum + band.count, 0);
  if (total === 0) return [];

  const exact = present.map((band) => ({ ...band, raw: (band.count * 100) / total }));
  const shares = exact.map((band) => ({ ...band, pct: Math.floor(band.raw) }));
  let leftover = 100 - shares.reduce((sum, band) => sum + band.pct, 0);
  const byRemainder = exact
    .map((band, index) => ({ index, remainder: band.raw - Math.floor(band.raw) }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const item of byRemainder) {
    if (leftover <= 0) break;
    shares[item.index]!.pct += 1;
    leftover -= 1;
  }
  return shares.map((band) => ({
    key: band.key,
    label: band.label,
    hint: band.hint,
    color: band.color,
    count: band.count,
    pct: band.pct,
  }));
}

export function formatDay(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split('-');
  const monthName = MONTHS[Number(month) - 1];
  if (!year || !monthName || !day) return iso;
  return `${Number(day)} de ${monthName} de ${year}`;
}

function blocIndex(code: string): number {
  const index = BLOC.indexOf(code);
  return index === -1 ? BLOC.length : index;
}

type Loose = Record<string, unknown>;

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function idsOf(row: Loose): Record<string, string> {
  const raw = row.external_ids ?? row.externalIds;
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'string' && value) out[key] = value;
  }
  return out;
}

async function fetchTable(name: string): Promise<Loose[]> {
  const rows: Loose[] = [];
  let offset = 0;
  let total = Number.POSITIVE_INFINITY;
  while (offset < total) {
    const response = await fetch(`${apiBase}/dev/tables/${name}?limit=50&offset=${offset}`);
    const data = (await response.json()) as {
      ok?: boolean;
      total?: number;
      rows?: Loose[];
      error?: string;
    };
    if (!response.ok || !data.ok || !data.rows) {
      throw new Error(data.error || `No se pudo leer ${name}`);
    }
    total = data.total ?? data.rows.length;
    rows.push(...data.rows);
    offset += data.rows.length;
    if (data.rows.length === 0) break;
  }
  return rows;
}

function ministryRank(organs: string[]): number {
  const ranks = organs.map((organ) => MINISTRY_RANK.indexOf(organ)).filter((rank) => rank >= 0);
  return ranks.length ? Math.min(...ranks) : MINISTRY_RANK.length;
}

export function buildRoster(persons: Loose[], terms: Loose[], parties: Loose[]): Roster {
  const partyByCode = new Map<string, { nombre: string; logo?: string; emphasis: ProgramEmphasis | null }>();
  for (const party of parties) {
    const abbreviation = text(party.abbreviation);
    if (!abbreviation) continue;
    const emphasisRaw = text(party.program_emphasis) ?? text(party.programEmphasis);
    partyByCode.set(abbreviation, {
      nombre: text(party.nombre) ?? abbreviation,
      logo: text(party.logo_url) ?? text(party.logoUrl),
      emphasis: emphasisRaw && isProgramEmphasis(emphasisRaw) ? emphasisRaw : null,
    });
  }

  const openTerms = new Map<string, { organ: string; cargo: string }[]>();
  for (const term of terms) {
    const personId = text(term.person_id) ?? text(term.personId);
    const end = term.end_date ?? term.endDate;
    if (!personId || end) continue;
    const list = openTerms.get(personId) ?? [];
    list.push({
      organ: text(term.organ_id) ?? text(term.organId) ?? '',
      cargo: text(term.cargo) ?? '',
    });
    openTerms.set(personId, list);
  }

  const politicians: Politician[] = [];
  for (const person of persons) {
    const id = text(person.id);
    const nombre = text(person.nombre);
    const external = idsOf(person);
    const rol = external.rol;
    if (!id || !nombre || (rol !== 'presidente' && rol !== 'ministro' && rol !== 'diputado' && rol !== 'senador')) {
      continue;
    }
    const partyCode = external.partido || 'IND';
    const party = partyByCode.get(partyCode);
    const mandates = openTerms.get(id) ?? [];
    const cargos = mandates.map((mandate) => mandate.cargo).filter(Boolean);
    const organs = mandates.map((mandate) => mandate.organ);
    const subrogante = external.subrogante === 'true';
    const cargo =
      rol === 'presidente'
        ? cargos[0] || 'Presidente de la República'
        : cargos.join(' · ') || (rol === 'diputado' ? 'Diputado' : rol === 'senador' ? 'Senador' : 'Ministro');
    const shorts = organs.map((organ) => MINISTRY_SHORT[organ]).filter(Boolean);
    const cargoShort =
      rol === 'ministro'
        ? `${shorts.join(' · ') || cargo}${subrogante ? ' (s)' : ''}`
        : rol === 'diputado'
          ? external.distrito
            ? `${cargo} · ${external.distrito}`
            : cargo
          : rol === 'senador'
            ? external.circunscripcion
              ? `${cargo} · ${external.circunscripcion}`
              : cargo
            : 'Presidente';

    const politician: Politician = {
      id,
      nombre,
      label: labelName(nombre),
      surname: surname(nombre),
      rol,
      cargo,
      cargoShort,
      partyCode,
      partyName: party?.nombre ?? (partyCode === 'IND' ? 'Independiente' : partyCode),
      partyLogo: party?.logo,
      emphasis: party?.emphasis ?? null,
      color: PARTY_COLOR[partyCode] ?? '#9aa0a6',
      foto: external.foto_url,
      distrito: external.distrito,
      circunscripcion: external.circunscripcion,
      region: external.region,
      nacimiento: external.nacimiento,
      sexo: external.sexo,
      periodo: external.periodo,
      comite: external.comite,
      ficha: external.ficha_url,
      nota: external.nota,
      subrogante,
      blurb: '',
    };
    politician.blurb = describe(politician);
    politicians.push(politician);
  }

  const byParty = (a: Politician, b: Politician) =>
    blocIndex(a.partyCode) - blocIndex(b.partyCode) || a.label.localeCompare(b.label, 'es');

  const president = politicians.find((person) => person.rol === 'presidente') ?? null;
  const ministers = politicians
    .filter((person) => person.rol === 'ministro')
    .sort((a, b) => {
      const rankA = ministryRank(openTerms.get(a.id)?.map((term) => term.organ) ?? []);
      const rankB = ministryRank(openTerms.get(b.id)?.map((term) => term.organ) ?? []);
      return rankA - rankB || a.label.localeCompare(b.label, 'es');
    });
  const deputies = politicians.filter((person) => person.rol === 'diputado').sort(byParty);
  const senators = politicians.filter((person) => person.rol === 'senador').sort(byParty);

  return {
    president,
    ministers,
    deputies,
    senators,
    byId: new Map(politicians.map((person) => [person.id, person])),
  };
}

function describe(person: Politician): string {
  const born = person.nacimiento ? ` Nació el ${formatDay(person.nacimiento)}.` : '';
  if (person.rol === 'presidente') {
    return `Presidente de la República desde el 11 de marzo de 2026. ${person.partyName}.${born}`;
  }
  if (person.rol === 'diputado') {
    const place = person.distrito
      ? `el distrito ${person.distrito}${person.region ? ` (${person.region})` : ''}`
      : 'su distrito';
    return `${person.cargo} por ${place}. ${person.partyName}.${born}`;
  }
  if (person.rol === 'senador') {
    const place = person.circunscripcion
      ? `la circunscripción ${person.circunscripcion}${person.region ? `, ${person.region}` : ''}`
      : 'su circunscripción';
    return `${person.cargo} por ${place}. ${person.partyName}.${born}`;
  }
  const sub = person.subrogante ? ' Ejerce como subrogante.' : '';
  return `${person.cargo}. ${person.partyName}.${sub}${born}`;
}

let rosterPromise: Promise<Roster> | null = null;

export function loadRoster(): Promise<Roster> {
  if (!rosterPromise) {
    rosterPromise = Promise.all([fetchTable('persons'), fetchTable('terms'), fetchTable('parties')])
      .then(([persons, terms, parties]) => buildRoster(persons, terms, parties))
      .catch((error: unknown) => {
        rosterPromise = null;
        throw error;
      });
  }
  return rosterPromise;
}
