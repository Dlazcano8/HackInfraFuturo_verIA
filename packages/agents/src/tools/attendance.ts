import {
  attendanceSourceId,
  type CongressAttendance,
} from '@veria/shared';
import { findPersonAttendance, readCongressAttendance, type Db } from '@veria/db';
import type { SearchKbHit } from './search-kb.js';

export type GetAttendanceArgs = {
  personId: string;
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
      `Fuente: ${row.officialSource}.`,
    ].join(' '),
    score: 1,
  };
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
