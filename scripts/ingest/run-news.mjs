import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { analyzeNews, createVelumClient } from '../../packages/agents/dist/index.js';
import { createDb, hasNews, linkNewsPeople, storeNews } from '../../packages/db/dist/index.js';
import { archiveArticles } from './news-archive.mjs';
import { newsPeopleMatcher } from './news-people.mjs';
import { ingestArticles, parseFeed } from './news.mjs';

const { feeds } = JSON.parse(
  await readFile(new URL('../../data/kbs/noticias-cl.json', import.meta.url), 'utf8'),
);
const { DATABASE_URL, VELUM_API_KEY } = process.env;
const snapshot = process.argv.includes('--snapshot');
if (!DATABASE_URL && !snapshot) throw new Error('Configura DATABASE_URL.');
const watch = process.argv.includes('--watch');
if (watch && snapshot) throw new Error('--snapshot ejecuta una sola pasada.');
const days = Number(process.argv.find((arg) => arg.startsWith('--days='))?.split('=')[1] ?? 7);
if (!Number.isInteger(days) || days < 1 || days > 7)
  throw new Error('--days debe estar entre 1 y 7.');
const client =
  VELUM_API_KEY && !snapshot && !process.argv.includes('--extracts-only')
    ? createVelumClient()
    : null;
const roster = JSON.parse(
  await readFile(new URL('../../data/processed/cl-persons.json', import.meta.url), 'utf8'),
);
const matchPeople = newsPeopleMatcher(roster);
const connection = snapshot ? null : createDb(DATABASE_URL);

async function fetchText(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000), redirect: 'error' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  const header = new TextDecoder().decode(bytes.slice(0, 160));
  const encoding = header.match(/encoding=["']([^"']+)["']/i)?.[1] ?? 'utf-8';
  return { text: new TextDecoder(encoding).decode(bytes), headers: response.headers };
}

async function processNews(article) {
  if (client) {
    try {
      return await analyzeNews(client, { title: article.title, body: article.body });
    } catch {
      console.warn('Velum no disponible para una noticia; se usaron extractos de la publicación.');
    }
  }
  const excerpts = (article.body.slice(0, 900).match(/.{1,300}(?:\s|$)|.{1,300}/gu) ?? [])
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 3);
  return { excerpts };
}

try {
  do {
    let errors = 0;
    const until = new Date();
    const since = new Date(+until - days * 24 * 60 * 60 * 1000);
    const snapshotRows = new Map();
    for (const feed of feeds) {
      try {
        console.log(`${feed.outlet}: consultando archivo y RSS de los últimos ${days} días.`);
        let failures = 0;
        const [archive, rss] = await Promise.allSettled([
          archiveArticles(feed, {
            since,
            until,
            fetchText,
            onError: () => {
              failures++;
            },
          }),
          fetchText(feed.url).then(({ text }) => parseFeed(text, feed)),
        ]);
        if (archive.status === 'rejected') {
          failures++;
          console.error(`${feed.outlet}: falló el archivo de los últimos ${days} días.`);
        }
        if (rss.status === 'rejected') console.warn(`${feed.outlet}: RSS no disponible.`);
        const articles = new Map();
        for (const source of [rss, archive]) {
          if (source.status !== 'fulfilled') continue;
          for (const article of source.value) {
            if (!article.publishedAt || article.publishedAt < since || article.publishedAt > until)
              continue;
            if ((articles.get(article.id)?.body.length ?? 0) <= article.body.length) {
              articles.set(article.id, article);
            }
          }
        }
        const seen = new Map();
        const match = (article) => {
          if (!seen.has(article.id)) seen.set(article.id, matchPeople(article));
          return seen.get(article.id);
        };
        const selected = [...articles.values()].filter(
          (article) =>
            feed.archive.kind !== 'cooperativa' ||
            /\/pais\/(?:politica|gobierno|presidente-kast|relaciones-exteriores)\//.test(
              article.url,
            ) ||
            match(article).length,
        );
        const result = await ingestArticles(selected, {
          exists: (id) => (connection ? hasNews(connection.db, id) : false),
          processNews,
          matchPeople: match,
          relink: (id, ids) => connection && linkNewsPeople(connection.db, id, ids),
          save: (source, excerpts) => {
            if (connection) return storeNews(connection.db, source, excerpts);
            const { id, title, url, publishedAt, metadata } = source;
            snapshotRows.set(id, {
              id,
              title,
              url,
              publishedAt,
              outlet: metadata.outlet,
              personIds: metadata.personIds,
              excerpts,
            });
            return true;
          },
          onError: (error) => {
            console.error(`${feed.outlet}: no se pudo guardar una noticia (${error.name}).`);
          },
        });
        console.log(feed.outlet, {
          ...(snapshot
            ? { candidates: result.candidates, collected: result.inserted, failed: result.failed }
            : result),
          linked: selected.filter((article) => match(article).length).length,
          archiveFailures: failures,
        });
        errors += result.failed + failures;
      } catch {
        errors++;
        console.error(`Falló la ingesta de ${feed.outlet}.`);
      }
    }
    if (snapshot && !errors) {
      const articles = [...snapshotRows.values()].sort(
        (a, b) => +b.publishedAt - +a.publishedAt || a.id.localeCompare(b.id),
      );
      const file = new URL('../../data/processed/noticias-semana-cl.json', import.meta.url);
      await writeFile(file, JSON.stringify({ from: since, to: until, articles }, null, 2) + '\n');
    }
    process.exitCode = errors ? 1 : 0;
    if (watch) await wait(30 * 60 * 1000);
  } while (watch);
} finally {
  await connection?.sql.end({ timeout: 5 });
}
