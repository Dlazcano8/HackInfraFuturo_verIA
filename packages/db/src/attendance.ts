import { readFile } from 'node:fs/promises';
import {
  attendanceSourceId,
  congressAttendanceSchema,
  type CongressAttendance,
} from '@veria/shared';
import { and, eq, sql } from 'drizzle-orm';
import { createDb, type Db } from './client.js';
import { CHILE_NEWS_KB_ID, storeChileSource } from './news.js';
import { sources } from './schema.js';

export async function readCongressAttendance(): Promise<CongressAttendance[]> {
  const path = new URL('../../../data/processed/asistencias-congreso-cl.json', import.meta.url);
  return congressAttendanceSchema.array().parse(JSON.parse(await readFile(path, 'utf8')));
}

function attendanceBody(row: CongressAttendance): string {
  const rate = `${(row.rate * 100).toFixed(1).replace('.', ',')}%`;
  const lines = [
    `Asistencia a sesiones de sala de ${row.nombre} (${row.role}) en el período legislativo vigente.`,
    `Presente en ${row.present} de ${row.computable} sesiones computables (${rate}).`,
    `Ausente con justificación: ${row.justified} sesiones.`,
    `Ausente sin justificación registrada: ${row.absent} sesiones.`,
    `Fuente oficial: ${row.officialSource}. Resumen publicado en Ficha Pública.`,
  ];
  if (row.justifications.length) {
    lines.push(
      `Justificaciones: ${row.justifications
        .map((item) => `${item.reason} (${item.sessions})`)
        .join('; ')}.`,
    );
  }
  if (row.months.length) {
    lines.push(
      `Detalle mensual: ${row.months
        .map((month) => `${month.month} presente ${month.present}, justificado ${month.justified}, ausente ${month.absent}`)
        .join('; ')}.`,
    );
  }
  return lines.join('\n');
}

export async function indexCongressAttendance(databaseUrl: string): Promise<void> {
  const rows = await readCongressAttendance();
  const { db, sql: pool } = createDb(databaseUrl);
  try {
    let updated = 0;
    for (const row of rows) {
      const body = attendanceBody(row);
      const changed = await storeChileSource(
        db,
        {
          id: attendanceSourceId(row.personId),
          kind: 'serve_record',
          title: `Asistencia · ${row.nombre}`,
          body,
          url: row.sourceUrl,
          publishedAt: new Date(row.asOf),
          authorityTier: 4,
          metadata: {
            personId: row.personId,
            nombre: row.nombre,
            chamber: row.chamber,
            role: row.role,
            present: row.present,
            justified: row.justified,
            absent: row.absent,
            computable: row.computable,
            rate: row.rate,
            months: row.months,
            justifications: row.justifications,
            contentType: 'attendance',
            officialSource: row.officialSource,
          },
        },
        [body],
        { refresh: true },
      );
      if (changed) updated += 1;
    }
    console.log(`Asistencias: ${rows.length} fichas, ${updated} incorporadas o actualizadas.`);
  } finally {
    await pool.end({ timeout: 5 });
  }
}

export async function findPersonAttendance(
  db: Db,
  personId: string,
): Promise<CongressAttendance | null> {
  const rows = await db
    .select({
      id: sources.id,
      title: sources.title,
      url: sources.url,
      publishedAt: sources.publishedAt,
      metadata: sources.metadata,
      body: sources.body,
    })
    .from(sources)
    .where(
      and(
        eq(sources.kbId, CHILE_NEWS_KB_ID),
        eq(sources.kind, 'serve_record'),
        sql`${sources.metadata}->>'personId' = ${personId}`,
        sql`${sources.metadata}->>'contentType' = 'attendance'`,
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const meta = row.metadata ?? {};
  return congressAttendanceSchema.parse({
    personId,
    nombre: String(meta.nombre ?? row.title.replace(/^Asistencia · /, '')),
    chamber: meta.chamber,
    role: meta.role,
    present: meta.present,
    justified: meta.justified,
    absent: meta.absent,
    computable: meta.computable,
    rate: meta.rate,
    months: meta.months ?? [],
    justifications: meta.justifications ?? [],
    sourceUrl: row.url,
    officialSource: meta.officialSource ?? 'Congreso Nacional',
    asOf: (row.publishedAt ?? new Date()).toISOString(),
  });
}

export function attendanceFromCatalog(
  rows: CongressAttendance[],
  personId: string,
): CongressAttendance | null {
  return rows.find((row) => row.personId === personId) ?? null;
}
