import { readFile } from 'node:fs/promises';
import { createDb, storePatrimonyDeclaration } from '../../packages/db/dist/index.js';
import { patrimonyDeclarationSchema } from '../../packages/shared/dist/index.js';
import { parsePatrimonyPage, patrimonyUrl } from './patrimony.mjs';

const options = process.argv.slice(2);
if (options.some((option) => !/^--person=[a-z0-9-]+$/.test(option))) {
  throw new Error('Usa --person=slug para limitar la carga a un perfil.');
}
const selected = new Set(options.map((option) => option.slice('--person='.length)));
const roster = JSON.parse(
  await readFile(new URL('../../data/processed/cl-persons.json', import.meta.url), 'utf8'),
);
const people = roster.flatMap(({ id, nombre, external_ids: ids }) => {
  if (!['diputado', 'senador'].includes(ids?.rol) || !ids?.ficha_url) return [];
  const ficha = ids.ficha_url;
  const slug = new URL(ficha).pathname.replace(/\/$/, '').split('/').at(-1);
  if (selected.size && !selected.has(slug)) return [];
  return [{ id, nombre, role: ids.rol, ficha, slug }];
});
if (!process.env.DATABASE_URL) throw new Error('Falta DATABASE_URL.');
if (!people.length || (selected.size && people.length !== selected.size)) {
  throw new Error('La nómina no contiene todos los perfiles solicitados.');
}

const { db, sql } = createDb(process.env.DATABASE_URL);
const stats = { updated: 0, unchanged: 0, noDeclaration: 0, errors: 0 };
let cursor = 0;
async function runBatch() {
  for (let index = cursor++; index < people.length; index = cursor++) {
    const person = people[index];
    try {
      const response = await fetch(patrimonyUrl(person.ficha), {
        signal: AbortSignal.timeout(18_000),
        redirect: 'error',
        headers: { 'User-Agent': 'VerIA/1.0 (+patrimonio parlamentario)' },
      });
      if (!response.ok) throw new Error(`Ficha Pública respondió HTTP ${response.status}.`);
      const draft = parsePatrimonyPage(await response.text(), person);
      if (!draft) {
        stats.noDeclaration++;
        continue;
      }
      const stored = await storePatrimonyDeclaration(db, patrimonyDeclarationSchema.parse(draft));
      stats[stored ? 'updated' : 'unchanged']++;
    } catch (error) {
      stats.errors++;
      // The parse or DB error can contain raw upstream data or connection details.
      const reason =
        error instanceof Error && /^Ficha Pública respondió HTTP \d+\.$/.test(error.message)
          ? error.message
          : 'No se pudo verificar, leer o almacenar la declaración.';
      console.error(`Patrimonio ${person.slug}: ${reason}`);
    }
  }
}

try {
  await Promise.all(Array.from({ length: Math.min(people.length, 4) }, runBatch));
  console.log(JSON.stringify({ consultados: people.length, ...stats }));
  if (stats.errors) process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
