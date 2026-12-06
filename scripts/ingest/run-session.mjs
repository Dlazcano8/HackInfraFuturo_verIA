import { readFile, writeFile } from 'node:fs/promises';
import { createVelumClient } from '../../packages/agents/dist/index.js';
import { createDb, readSessionStatements, replaceSessionStatements } from '../../packages/db/dist/index.js';
import { laborParlamentariaUrl, reviewSessionTranscript, sessionUrlsToImport } from './session-transcript.mjs';

const catalog = process.argv.includes('--catalogo');
const skipExisting = process.argv.includes('--si-falta');
const snapshot = process.argv.includes('--snapshot');
const snapshotFile = new URL('../../data/processed/sesiones-declaraciones-cl.json', import.meta.url);
const pageUrl = process.argv.find((arg) => arg.startsWith('--url='))?.slice('--url='.length);
if (!catalog && !pageUrl) {
  throw new Error('Indicá --url=https://www.bcn.cl/laborparlamentaria/documento?id=… o --catalogo.');
}
if (!process.env.DATABASE_URL) throw new Error('Configura DATABASE_URL.');

const requested = catalog
  ? JSON.parse(await readFile(new URL('../../data/processed/sesiones-bcn.json', import.meta.url), 'utf8'))
  : [pageUrl];
if (!Array.isArray(requested) || requested.some((url) => typeof url !== 'string')) {
  throw new Error('El catálogo de sesiones tiene que ser una lista de URLs.');
}

const connection = createDb(process.env.DATABASE_URL);
let urls = requested;
try {
  if (skipExisting) {
    const indexed = [];
    for (const url of requested) {
      const { documentId } = laborParlamentariaUrl(url);
      const stored = await readSessionStatements(connection.db, { documentId });
      if (stored.length) {
        console.log(`Sesión ${documentId} ya indexada (${stored.length}).`);
        indexed.push(documentId);
      }
    }
    urls = sessionUrlsToImport(requested, indexed);
  }
  if (!urls.length) {
    console.log('No hay sesiones nuevas para indexar.');
  } else if (!process.env.VELUM_API_KEY) {
    throw new Error('Configura VELUM_API_KEY.');
  } else {
    const roster = JSON.parse(
      await readFile(new URL('../../data/processed/cl-persons.json', import.meta.url), 'utf8'),
    );
    const client = createVelumClient();
    const saved = [];
    for (const url of urls) {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(30_000),
        headers: { 'user-agent': 'VerIA/sesion' },
      });
      if (!response.ok) throw new Error(`La BCN respondió HTTP ${response.status} para ${url}.`);
      const { session, statements, counts } = await reviewSessionTranscript({
        html: await response.text(),
        url,
        roster,
        batchSize: 4,
        chat: (messages) =>
          client.chat(messages, {
            model: 'fast',
            temperature: 0,
            maxTokens: 8192,
            reasoningEffort: 'none',
            timeoutMs: 120_000,
          }),
      });
      const drafts = statements.map((statement) => ({
        ...statement,
        publishedAt: statement.date ? new Date(`${statement.date}T15:00:00.000Z`).toISOString() : null,
      }));
      saved.push(...drafts);
      if (snapshot) await writeFile(snapshotFile, `${JSON.stringify(saved, null, 2)}\n`);
      await replaceSessionStatements(
        connection.db,
        session.documentId,
        drafts.map((statement) => ({
          ...statement,
          publishedAt: statement.publishedAt ? new Date(statement.publishedAt) : null,
        })),
      );
      console.log(
        `Sesión ${session.number ?? 's/n'} de ${session.chamber} (${session.date ?? 'sin fecha'}): ` +
          `${counts.turns} intervenciones, ${counts.kept} guardadas, ${counts.passing} de trámite, ` +
          `${counts.unmatched} sin persona en la nómina, ${counts.dropped} descartadas.`,
      );
    }
  }
} finally {
  await connection.sql.end({ timeout: 5 });
}
