import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DevTableName } from './dev-tables.js';
import { DEV_TABLE_NAMES } from './dev-tables.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Maps DB table names → seed JSON files under data/processed (empty = no rows). */
const FILES_BY_TABLE: Record<DevTableName, string[]> = {
  kbs: ['kbs.json'],
  sources: ['sources.json'],
  source_chunks: [],
  persons: ['persons.json', 'cl-persons.json'],
  parties: ['cl-parties.json'],
  organs: ['cl-organs.json'],
  terms: ['cl-terms.json'],
  relations: [],
  claims: ['claims.json'],
  verdicts: ['verdicts.json'],
  sanity_counters: [],
};

function resolveProcessedDir(): string {
  return path.resolve(__dirname, '../../../data/processed');
}

async function readJsonRows(file: string): Promise<Record<string, unknown>[]> {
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

async function readTableRows(name: DevTableName): Promise<Record<string, unknown>[]> {
  const files = FILES_BY_TABLE[name];
  const rows: Record<string, unknown>[] = [];
  for (const file of files) {
    rows.push(...(await readJsonRows(file)));
  }
  return rows;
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
