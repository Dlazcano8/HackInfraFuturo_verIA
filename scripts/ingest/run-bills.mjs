import { readFile, writeFile } from 'node:fs/promises';
import { billSchema } from '../../packages/shared/dist/index.js';
import {
  CHILE_NEWS_KB_ID,
  createDb,
  findEvidence,
  readBill,
  storeBill,
} from '../../packages/db/dist/index.js';
import { citedBillNews, discoverBillNews, mergeBillNews } from './bill-news.mjs';
import { refreshSenateVotes, senateDirectory } from './bills-senate.mjs';
import {
  affiliationUrl,
  discoverChamberBills,
  readAffiliations,
  readChamberBill,
} from './bills.mjs';

const load = async (name) =>
  JSON.parse(await readFile(new URL(`../../data/processed/${name}`, import.meta.url), 'utf8'));
const editorial = await load('proyectos-editorial-cl.json');
const roster = await load('cl-persons.json');
const senate = senateDirectory(roster, await load('cl-parties.json'));
const people = new Map(
  roster.filter((p) => p.external_ids?.camara_id).map((p) => [p.external_ids.camara_id, p]),
);
const editorialIds = Object.keys(editorial);

async function fetchXml(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
  const xml = await response.text();
  if (xml.length > 5_000_000) throw new Error('Respuesta legislativa demasiado grande');
  return xml;
}

const demo = process.argv.includes('--generar-demo');
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Santiago' }).format();
const projectIds = [...editorialIds];
if (!demo && !process.argv.includes('--solo-demo')) {
  try {
    const discovered = await discoverChamberBills(fetchXml, today);
    projectIds.push(...discovered.filter((id) => !editorial[id]).slice(0, 12));
  } catch (error) {
    console.error('No se pudo descubrir proyectos nuevos.', error.message);
    process.exitCode = 1;
  }
}
const affiliates = readAffiliations(await fetchXml(affiliationUrl));
const connection = demo ? null : createDb(process.env.DATABASE_URL ?? '');
const output = [];
try {
  for (const id of projectIds) {
    try {
      const existing = connection ? await readBill(connection.db, id) : null;
      const snapshot = await readChamberBill(
        id,
        fetchXml,
        people,
        affiliates,
        editorial[id],
        existing,
      );
      try {
        await refreshSenateVotes(snapshot, fetchXml, senate);
      } catch (error) {
        console.warn(`${id}: no se actualizó el respaldo del Senado. ${error.message}`);
      }
      if (connection) {
        const newsHits = await findEvidence(connection.db, id, CHILE_NEWS_KB_ID, 12, {
          kinds: ['news'],
        });
        const indexed = newsHits
          .map((hit) =>
            citedBillNews(id, {
              ...hit,
              date: hit.publishedAt?.toISOString().slice(0, 10),
            }),
          )
          .filter(Boolean);
        let discovered = [];
        if (process.env.FIRECRAWL_API_KEY && editorial[id] && !process.argv.includes('--sin-web')) {
          try {
            discovered = await discoverBillNews(id, process.env.FIRECRAWL_API_KEY);
          } catch (error) {
            console.warn(`${id}: se conserva la cobertura anterior. ${error.message}`);
          }
        }
        snapshot.news = mergeBillNews(snapshot.news, existing?.news ?? [], indexed, discovered);
      }
      const bill = billSchema.parse(snapshot);
      if (connection) await storeBill(connection.db, bill, true);
      else output.push(bill);
      console.log(
        `${id}: ${bill.votes.length} votaciones y ${bill.votes.reduce((sum, vote) => sum + vote.ballots.length, 0)} votos registrados.`,
      );
    } catch (error) {
      console.error(`${id}: ${error.message}`);
      process.exitCode = 1;
    }
  }
  if (demo && !process.exitCode) {
    await writeFile(
      new URL('../../data/processed/proyectos-cl.json', import.meta.url),
      JSON.stringify(output, null, 2) + '\n',
    );
  }
} finally {
  if (connection) await connection.sql.end({ timeout: 5 });
}
