import { readFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { analyzeNews, createVelumClient } from '../../packages/agents/dist/index.js';
import { createDb, hasNews, storeNews } from '../../packages/db/dist/index.js';
import { ingestFeed } from './news.mjs';

const { feeds } = JSON.parse(
  await readFile(new URL('../../data/kbs/noticias-cl.json', import.meta.url), 'utf8'),
);
const { DATABASE_URL, VELUM_API_KEY } = process.env;
if (!DATABASE_URL || !VELUM_API_KEY) throw new Error('Configura DATABASE_URL y VELUM_API_KEY.');
const watch = process.argv.includes('--watch');
const client = createVelumClient();
const { db, sql } = createDb(DATABASE_URL);

async function fetchFeed(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`RSS HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  const header = new TextDecoder().decode(bytes.slice(0, 160));
  const encoding = header.match(/encoding=["']([^"']+)["']/i)?.[1] ?? 'utf-8';
  return new TextDecoder(encoding).decode(bytes);
}

try {
  do {
    let errors = 0;
    for (const feed of feeds) {
      try {
        const result = await ingestFeed(feed, {
          fetchFeed,
          exists: (id) => hasNews(db, id),
          processNews: (article) => analyzeNews(client, article),
          save: (source, excerpts) => storeNews(db, source, excerpts),
          onError: (error) => {
            const status = error.message?.match(/^Velum chat failed \((\d{3})\)/)?.[1];
            const emptyReply = error.message?.startsWith('Velum chat returned empty content');
            const reason = status
              ? `Velum HTTP ${status}`
              : emptyReply
                ? 'Velum sin respuesta'
                : error.name;
            console.error(`${feed.outlet}: no se pudo procesar una noticia (${reason}).`);
          },
        });
        console.log(feed.outlet, result);
        errors += result.failed;
      } catch {
        errors++;
        console.error(`Falló la ingesta RSS de ${feed.outlet}.`);
      }
    }
    process.exitCode = errors ? 1 : 0;
    if (watch) await wait(30 * 60 * 1000);
  } while (watch);
} finally {
  await sql.end({ timeout: 5 });
}
