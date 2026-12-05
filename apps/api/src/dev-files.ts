import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DevTableName } from './dev-tables.js';
import { DEV_TABLE_NAMES } from './dev-tables.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Maps DB table names → seed JSON under data/processed (null = empty stub). */
const FILE_BY_TABLE: Record<DevTableName, string | null> = {
  kbs: 'kbs.json',
  sources: 'sources.json',
  source_chunks: null,
  persons: 'persons.json',
  parties: null,
  organs: null,
  terms: null,
  relations: null,
  claims: 'claims.json',
  verdicts: 'verdicts.json',
  sanity_counters: null,
};

function resolveProcessedDir(): string {
  return path.resolve(__dirname, '../../../data/processed');
}

async function readTableRows(name: DevTableName): Promise<Record<string, unknown>[]> {
  const file = FILE_BY_TABLE[name];
  if (!file) return [];
  const full = path.join(resolveProcessedDir(), file);
  try {
    const raw = await fs.readFile(full, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed as Record<string, unknown>[];
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

export async function listFileTableTotals(): Promise<Array<{ name: DevTableName; total: number }>> {
  const out: Array<{ name: DevTableName; total: number }> = [];
  for (const name of DEV_TABLE_NAMES) {
    const rows = await readTableRows(name);
    out.push({ name, total: rows.length });
  }
  return out;
}

export async function fetchFileTableRows(
  name: DevTableName,
  limit: number,
  offset: number,
): Promise<{ total: number; rows: Record<string, unknown>[] }> {
  const all = await readTableRows(name);
  return {
    total: all.length,
    rows: all.slice(offset, offset + limit),
  };
}
