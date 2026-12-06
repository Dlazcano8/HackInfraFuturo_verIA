import { readFile } from 'node:fs/promises';
import { billSchema, bulletinSchema } from '../../packages/shared/dist/index.js';
import { refreshSenateVotes, senateDirectory } from './bills-senate.mjs';
import {
  affiliationUrl,
  linkChamberProfiles,
  readAffiliations,
  readChamberBill,
} from './bills.mjs';

const load = async (name) =>
  JSON.parse(await readFile(new URL(`../../data/processed/${name}`, import.meta.url), 'utf8'));

export async function fetchLegislativeDocument(url, fetcher = fetch, signal) {
  const timeout = AbortSignal.timeout(10_000);
  const response = await fetcher(url, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
  const content = await response.text();
  if (content.length > 5_000_000) throw new Error('Respuesta legislativa demasiado grande');
  return content;
}

export async function createBillImporter({
  fetchDocument = fetchLegislativeDocument,
  onSenateError = () => {},
} = {}) {
  const [editorial, roster, parties] = await Promise.all([
    load('proyectos-editorial-cl.json'),
    load('cl-persons.json'),
    load('cl-parties.json'),
  ]);
  const senate = senateDirectory(roster, parties);
  const people = new Map(
    roster.filter((p) => p.external_ids?.camara_id).map((p) => [p.external_ids.camara_id, p]),
  );
  const affiliations = readAffiliations(await fetchDocument(affiliationUrl));
  return {
    editorialIds: Object.keys(editorial),
    async read(bulletin, existing = null) {
      bulletinSchema.parse(bulletin);
      const snapshot = await readChamberBill(
        bulletin,
        fetchDocument,
        people,
        affiliations,
        editorial[bulletin],
        existing,
      );
      linkChamberProfiles(snapshot, roster);
      try {
        await refreshSenateVotes(snapshot, fetchDocument, senate);
      } catch (error) {
        onSenateError(bulletin, error);
      }
      return billSchema.parse(snapshot);
    },
  };
}
