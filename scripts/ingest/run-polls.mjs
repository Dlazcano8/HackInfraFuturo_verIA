import { readFile } from 'node:fs/promises';
import { createDb, storePollEdition } from '../../packages/db/dist/index.js';
import { pollEditionSchema } from '../../packages/shared/dist/index.js';
import { discoverPolls } from './polls.mjs';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('Falta DATABASE_URL.');

async function readCatalog(file) {
  return JSON.parse(
    await readFile(new URL(`../../data/processed/${file}`, import.meta.url), 'utf8'),
  );
}

async function fetchPage(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) {
    throw new Error(`Respuesta inesperada (${response.status}) de ${url}`);
  }
  return response.text();
}

const reviewed = pollEditionSchema.array().parse(await readCatalog('encuestas-cl.json'));
const { db, sql } = createDb(databaseUrl);
try {
  let changed = 0;
  for (const edition of reviewed)
    changed += await storePollEdition(db, edition, { reviewed: true });
  console.log(`Encuestas revisadas: ${changed} registros nuevos o actualizados.`);
  if (!process.argv.includes('--solo-curadas')) {
    const outcomes = await discoverPolls({
      fetchPage,
      roster: await readCatalog('cl-persons.json'),
      reviewedUrls: new Set(reviewed.map(({ url }) => url)),
    });
    for (const outcome of outcomes) {
      if (outcome.status === 'rejected') {
        console.error(outcome.reason instanceof Error ? outcome.reason.message : outcome.reason);
        process.exitCode = 1;
        continue;
      }
      const { edition, ...status } = outcome.value;
      const stored = edition ? await storePollEdition(db, pollEditionSchema.parse(edition)) : 0;
      console.log({ ...status, stored });
    }
  }
} finally {
  await sql.end({ timeout: 5 });
}
