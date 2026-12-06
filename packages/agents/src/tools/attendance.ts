import {
  attendanceSourceId,
  type AttendanceChamber,
  type CongressAttendance,
} from '@veria/shared';
import { findPersonAttendance, readCongressAttendance, type Db } from '@veria/db';
import type { SearchKbHit } from './search-kb.js';

export type GetAttendanceArgs = {
  personId: string;
};

export type AttendanceRankMetric = 'absent' | 'justified' | 'present' | 'rate_low' | 'rate_high';

export type AttendanceRankScope =
  | { kind: 'total' }
  | { kind: 'latest_month' }
  | { kind: 'month'; month: string };

export type AttendanceRankQuery = {
  role?: 'diputado' | 'senador';
  chamber?: AttendanceChamber;
  metric: AttendanceRankMetric;
  scope: AttendanceRankScope;
  limit: number;
};

export type AttendanceRankRow = {
  row: CongressAttendance;
  value: number;
  month?: string;
  present: number;
  justified: number;
  absent: number;
};

export async function getAttendance(
  args: GetAttendanceArgs,
  db?: Db,
): Promise<CongressAttendance | null> {
  if (db) {
    const fromDb = await findPersonAttendance(db, args.personId);
    if (fromDb) return fromDb;
  }
  const catalog = await readCongressAttendance();
  return catalog.find((row) => row.personId === args.personId) ?? null;
}

export function attendanceEvidence(row: CongressAttendance): SearchKbHit {
  const rate = `${(row.rate * 100).toFixed(1).replace('.', ',')}%`;
  const months = row.months
    .slice(-4)
    .map((month) => `${month.month}: presente ${month.present}, justificado ${month.justified}, ausente ${month.absent}`)
    .join('; ');
  return {
    sourceId: attendanceSourceId(row.personId),
    chunkId: `${attendanceSourceId(row.personId)}-0`,
    title: `Asistencia · ${row.nombre}`,
    kind: 'serve_record',
    authorityTier: 4,
    url: row.sourceUrl,
    references: null,
    publishedAt: new Date(row.asOf),
    content: [
      `Asistencia a sesiones de sala de ${row.nombre} (${row.role}).`,
      `Presente: ${row.present} de ${row.computable} (${rate}).`,
      `Ausente con justificación: ${row.justified}.`,
      `Ausente sin justificación: ${row.absent}.`,
      months ? `Detalle reciente: ${months}.` : '',
      `Fuente: ${row.officialSource}.`,
    ]
      .filter(Boolean)
      .join(' '),
    score: 1,
  };
}

const attendanceTopic =
  /asistenc|inasistenc|ausenci|ausent(?:e|es|ismo)?|justificad|presente en (?:el )?congreso|sesiones de sala/i;

export function wantsAttendanceData(text: string): boolean {
  return attendanceTopic.test(text);
}

export function parseAttendanceRankQuery(text: string): AttendanceRankQuery | null {
  if (!wantsAttendanceData(text)) return null;
  const folded = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '');

  const role = /\bdiputad|\bcamara\b/i.test(folded)
    ? ('diputado' as const)
    : /\bsenad/i.test(folded)
      ? ('senador' as const)
      : undefined;
  const chamber = role === 'diputado' ? ('camara' as const) : role === 'senador' ? ('senado' as const) : undefined;

  let metric: AttendanceRankMetric = 'absent';
  if (/sin justific|injustific/.test(folded)) metric = 'absent';
  else if (/justific/.test(folded) && !/inasistenc|ausenc/.test(folded)) metric = 'justified';
  else if (/mejor (?:tasa|asistencia)|mas asistencia|mayor asistencia/.test(folded)) metric = 'rate_high';
  else if (/peor (?:tasa|asistencia)|menos asistencia|menor asistencia/.test(folded)) metric = 'rate_low';
  else if (/inasistenc|ausenc/.test(folded)) metric = 'absent';

  const monthMatch = folded.match(/\b(20\d{2})[-/](0[1-9]|1[0-2])\b/);
  const scope: AttendanceRankScope = monthMatch
    ? { kind: 'month', month: `${monthMatch[1]}-${monthMatch[2]}` }
    : /ultimo mes|mes pasado|este mes|mes actual|ultimos? 30 dias/.test(folded)
      ? { kind: 'latest_month' }
      : { kind: 'total' };

  return { role, chamber, metric, scope, limit: 8 };
}

function latestMonth(rows: CongressAttendance[]): string | undefined {
  const months = [
    ...new Set(rows.flatMap((row) => row.months.map((month) => month.month))),
  ].sort();
  return months.at(-1);
}

function metricValue(
  row: CongressAttendance,
  metric: AttendanceRankMetric,
  month?: { present: number; justified: number; absent: number },
): number {
  if (month) {
    if (metric === 'absent') return month.absent;
    if (metric === 'justified') return month.justified;
    if (metric === 'present') return month.present;
    const computable = month.present + month.justified + month.absent;
    const rate = computable ? month.present / computable : 0;
    return metric === 'rate_high' ? rate : -rate;
  }
  if (metric === 'absent') return row.absent;
  if (metric === 'justified') return row.justified;
  if (metric === 'present') return row.present;
  return metric === 'rate_high' ? row.rate : -row.rate;
}

export function rankAttendance(
  rows: CongressAttendance[],
  query: AttendanceRankQuery,
): AttendanceRankRow[] {
  const filtered = rows.filter((row) => {
    if (query.role && row.role !== query.role) return false;
    if (query.chamber && row.chamber !== query.chamber) return false;
    return true;
  });
  const month =
    query.scope.kind === 'month'
      ? query.scope.month
      : query.scope.kind === 'latest_month'
        ? latestMonth(filtered)
        : undefined;

  const ranked = filtered
    .map((row) => {
      const bucket = month ? row.months.find((item) => item.month === month) : undefined;
      if (month && !bucket) {
        return {
          row,
          value: -1,
          month,
          present: 0,
          justified: 0,
          absent: 0,
        };
      }
      const present = bucket?.present ?? row.present;
      const justified = bucket?.justified ?? row.justified;
      const absent = bucket?.absent ?? row.absent;
      return {
        row,
        value: metricValue(row, query.metric, bucket),
        month,
        present,
        justified,
        absent,
      };
    })
    .filter((item) => item.value >= 0 || query.metric === 'rate_low' || query.metric === 'rate_high')
    .sort((a, b) => b.value - a.value || a.row.nombre.localeCompare(b.row.nombre, 'es'));

  return ranked.slice(0, Math.max(1, query.limit));
}

function metricLabel(metric: AttendanceRankMetric): string {
  if (metric === 'absent') return 'inasistencias sin justificación';
  if (metric === 'justified') return 'ausencias justificadas';
  if (metric === 'present') return 'presencias en sala';
  if (metric === 'rate_high') return 'tasa de asistencia';
  return 'menor tasa de asistencia';
}

export function attendanceRankingEvidence(
  ranked: AttendanceRankRow[],
  query: AttendanceRankQuery,
): SearchKbHit[] {
  if (!ranked.length) return [];
  const month = ranked[0]?.month;
  const who = query.role === 'senador' ? 'senadores' : query.role === 'diputado' ? 'diputados' : 'parlamentarios';
  const period = month ? `en ${month}` : 'en el período legislativo indexado';
  const lines = ranked.map((item, index) => {
    const score =
      query.metric === 'rate_high' || query.metric === 'rate_low'
        ? `${(Math.abs(item.value) * 100).toFixed(1).replace('.', ',')}%`
        : String(item.value);
    return `${index + 1}. ${item.row.nombre} — ${score} (${item.present} presente, ${item.justified} justificado, ${item.absent} ausente sin justificación). ${item.row.sourceUrl}`;
  });
  const summary: SearchKbHit = {
    sourceId: `asistencia-ranking-${query.metric}-${month ?? 'total'}`,
    chunkId: `asistencia-ranking-${query.metric}-${month ?? 'total'}-0`,
    title: `Ranking de asistencia · ${who}`,
    kind: 'serve_record',
    authorityTier: 4,
    url: ranked[0]!.row.sourceUrl,
    references: null,
    publishedAt: new Date(ranked[0]!.row.asOf),
    content: [
      `Ranking de ${who} por ${metricLabel(query.metric)} ${period}.`,
      `Datos indexados desde Ficha Pública / Congreso Visible.`,
      ...lines,
      month
        ? `El mes usado es el último mes con registros en la KB (${month}).`
        : 'Los totales corresponden al período legislativo vigente indexado.',
    ].join(' '),
    score: 1,
  };
  return [summary, ...ranked.slice(0, 3).map((item) => attendanceEvidence(item.row))];
}

export async function loadAttendanceRankingEvidence(text: string): Promise<SearchKbHit[]> {
  const query = parseAttendanceRankQuery(text);
  if (!query) return [];
  // Catalog JSON keeps the monthly breakdown for every legislator used by rankings.
  const ranked = rankAttendance(await readCongressAttendance(), query);
  return attendanceRankingEvidence(ranked, query);
}

export const getAttendanceToolDef = {
  name: 'get_attendance',
  description:
    'Lee la asistencia a sesiones de sala de un diputado o senador indexada desde Ficha Pública.',
  parameters: {
    type: 'object',
    properties: {
      personId: { type: 'string', description: 'UUID del político en la nómina' },
    },
    required: ['personId'],
  },
} as const;

export const rankAttendanceToolDef = {
  name: 'rank_attendance',
  description:
    'Ranking de diputados o senadores por asistencia o inasistencias (totales o de un mes), usando la KB indexada.',
  parameters: {
    type: 'object',
    properties: {
      role: { type: 'string', enum: ['diputado', 'senador'] },
      metric: { type: 'string', enum: ['absent', 'justified', 'present', 'rate_low', 'rate_high'] },
      month: { type: 'string', description: 'YYYY-MM o latest' },
      limit: { type: 'number' },
    },
  },
} as const;
