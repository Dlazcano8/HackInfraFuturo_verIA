import { writeFile } from 'node:fs/promises';
import {
  CHILE_NEWS_KB_ID,
  createDb,
  findEvidence,
  readBill,
  storeBill,
} from '../../packages/db/dist/index.js';
import { citedBillNews, discoverBillNews, mergeBillNews } from './bill-news.mjs';
import { createBillImporter, fetchLegislativeDocument } from './bill-snapshot.mjs';
import { discoverChamberBills } from './bills.mjs';

const importer = await createBillImporter({
  onSenateError: (id, error) =>
    console.warn(`${id}: no se actualizó el respaldo del Senado. ${error.message}`),
});
const { editorialIds } = importer;

const demo = process.argv.includes('--generar-demo');
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Santiago' }).format();
const projectIds = [...editorialIds];
if (!demo && !process.argv.includes('--solo-demo')) {
  try {
    const discovered = await discoverChamberBills(fetchLegislativeDocument, today);
    projectIds.push(...discovered.filter((id) => !editorialIds.includes(id)).slice(0, 12));
  } catch (error) {
    console.error('No se pudo descubrir proyectos nuevos.', error.message);
    process.exitCode = 1;
  }
}
const connection = demo ? null : createDb(process.env.DATABASE_URL ?? '');
const output = [];
try {
  for (const id of projectIds) {
    try {
      const existing = connection ? await readBill(connection.db, id) : null;
      const bill = await importer.read(id, existing);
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
        if (
          process.env.FIRECRAWL_API_KEY &&
          editorialIds.includes(id) &&
          !process.argv.includes('--sin-web')
        ) {
          try {
            discovered = await discoverBillNews(id, process.env.FIRECRAWL_API_KEY);
          } catch (error) {
            console.warn(`${id}: se conserva la cobertura anterior. ${error.message}`);
          }
        }
        bill.news = mergeBillNews(bill.news, existing?.news ?? [], indexed, discovered);
      }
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
