import {
  claims,
  kbs,
  organs,
  parties,
  persons,
  relations,
  sanityCounters,
  sourceChunks,
  sources,
  terms,
  verdicts,
  type Db,
} from '@veria/db';
import { count } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';

/** Whitelist of tables browsable from /dev (KB + graph + claims). */
export const DEV_TABLES = {
  kbs,
  sources,
  source_chunks: sourceChunks,
  persons,
  parties,
  organs,
  terms,
  relations,
  claims,
  verdicts,
  sanity_counters: sanityCounters,
} as const;

export type DevTableName = keyof typeof DEV_TABLES;

export const DEV_TABLE_NAMES = Object.keys(DEV_TABLES) as DevTableName[];

function isDevTableName(name: string): name is DevTableName {
  return name in DEV_TABLES;
}

export function parseDevTableName(name: string): DevTableName | null {
  return isDevTableName(name) ? name : null;
}

function serializeRow(table: DevTableName, row: Record<string, unknown>): Record<string, unknown> {
  if (table === 'source_chunks' && 'embedding' in row) {
    const { embedding, ...rest } = row;
    return {
      ...rest,
      embedding: embedding == null ? null : '[vector omitted]',
    };
  }
  return row;
}

export async function listDevTableTotals(
  db: Db,
): Promise<Array<{ name: DevTableName; total: number }>> {
  const out: Array<{ name: DevTableName; total: number }> = [];
  for (const name of DEV_TABLE_NAMES) {
    const table = DEV_TABLES[name] as PgTable;
    const [row] = await db.select({ value: count() }).from(table);
    out.push({ name, total: Number(row?.value ?? 0) });
  }
  return out;
}

export async function fetchDevTableRows(
  db: Db,
  name: DevTableName,
  limit: number,
  offset: number,
): Promise<{ total: number; rows: Record<string, unknown>[] }> {
  const table = DEV_TABLES[name] as PgTable;
  const [totalRow] = await db.select({ value: count() }).from(table);
  const total = Number(totalRow?.value ?? 0);
  const rawRows = (await db.select().from(table).limit(limit).offset(offset)) as Record<
    string,
    unknown
  >[];
  const rows = rawRows.map((row) => serializeRow(name, row));
  return { total, rows };
}
