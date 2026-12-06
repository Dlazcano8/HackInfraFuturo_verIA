import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { isProgramEmphasis, PROGRAM_EMPHASES } from '@veria/shared';
import { listFileTableTotals } from './dev-files.js';

const processedDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../data/processed');

type PersonSeed = {
  id: string;
  nombre: string;
  external_ids?: Record<string, string>;
};

type TermSeed = {
  id: string;
  person_id: string;
  organ_id?: string;
  party_id?: string;
  cargo: string;
  start_date?: string;
  end_date?: string;
};

type OrganSeed = {
  id: string;
  nombre: string;
  kind?: string;
};

type PartySeed = {
  id: string;
  nombre: string;
  abbreviation?: string;
  logo_url?: string;
  program_emphasis?: string;
};

async function readJson<T>(name: string): Promise<T> {
  const raw = await fs.readFile(path.join(processedDir, name), 'utf8');
  return JSON.parse(raw) as T;
}

describe('Chile roster 2026-12-05', () => {
  it('covers deputies, senators, the president and one open term per ministry', async () => {
    const persons = await readJson<PersonSeed[]>('cl-persons.json');
    const terms = await readJson<TermSeed[]>('cl-terms.json');
    const organs = await readJson<OrganSeed[]>('cl-organs.json');

    const byRol = new Map<string, number>();
    for (const person of persons) {
      const rol = person.external_ids?.rol ?? '';
      byRol.set(rol, (byRol.get(rol) ?? 0) + 1);
      assert.equal(person.external_ids?.corte, '2026-12-05');
      assert.equal(person.external_ids?.pais, 'CL');
      for (const key of Object.keys(person.external_ids ?? {})) {
        assert.equal(key.toLowerCase().includes('rut'), false, person.nombre);
      }
    }

    assert.equal(byRol.get('diputado'), 155);
    assert.equal(byRol.get('senador'), 50);
    assert.equal(byRol.get('presidente'), 1);

    const president = persons.find((person) => person.external_ids?.rol === 'presidente');
    assert.ok(president);
    const presidentTerm = terms.find(
      (term) => term.person_id === president.id && term.organ_id === 'organ-presidencia',
    );
    assert.ok(presidentTerm);
    assert.equal(presidentTerm.end_date, undefined);
    assert.equal(presidentTerm.cargo, 'Presidente de la República');

    const ministries = organs.filter((organ) => organ.kind === 'ministerio');
    assert.equal(ministries.length, 25);
    for (const organ of ministries) {
      const open = terms.filter((term) => term.organ_id === organ.id && term.end_date == null);
      assert.equal(open.length, 1, organ.id);
    }

    const vivienda = terms.find((term) => term.id === 'term-cl-min-vivienda');
    assert.ok(vivienda);
    assert.equal(vivienda.start_date, '2026-12-05');
    assert.equal(vivienda.end_date, undefined);
    assert.match(vivienda.cargo, /subrogante/i);
    const holder = persons.find((person) => person.id === vivienda.person_id);
    assert.ok(holder);
    assert.equal(holder.nombre, 'Natalia Andrea Aguilar Bravo');
  });

  it('gives every roster person a photo and every party except Independiente a logo', async () => {
    const persons = await readJson<PersonSeed[]>('cl-persons.json');
    const parties = await readJson<PartySeed[]>('cl-parties.json');

    for (const person of persons) {
      const foto = person.external_ids?.foto_url ?? '';
      assert.match(foto, /^https:\/\//, person.nombre);
    }

    const independiente = parties.find((party) => party.id === 'partido-ind');
    assert.ok(independiente);
    assert.equal(independiente.logo_url, undefined);

    const withLogo = parties.filter((party) => party.id !== 'partido-ind');
    assert.ok(withLogo.length >= 1);
    for (const party of withLogo) {
      assert.match(party.logo_url ?? '', /^https:\/\//, party.id);
    }
  });

  it('assigns a descriptive program emphasis to every party except Independiente', async () => {
    const parties = await readJson<PartySeed[]>('cl-parties.json');
    const keys = new Set(PROGRAM_EMPHASES.map((item) => item.key));
    assert.equal(keys.size, 5);

    const independiente = parties.find((party) => party.id === 'partido-ind');
    assert.ok(independiente);
    assert.equal(independiente.program_emphasis, undefined);

    const placed = parties.filter((party) => party.id !== 'partido-ind');
    assert.equal(placed.length, 17);
    for (const party of placed) {
      assert.ok(party.program_emphasis && isProgramEmphasis(party.program_emphasis), party.id);
    }
  });

  it('is visible in the /dev file fallback together with the demo persons', async () => {
    const demoPersons = await readJson<PersonSeed[]>('persons.json');
    const rosterPersons = await readJson<PersonSeed[]>('cl-persons.json');
    const rosterTerms = await readJson<TermSeed[]>('cl-terms.json');
    const tables = await listFileTableTotals();
    const byName = Object.fromEntries(tables.map((table) => [table.name, table.total]));

    assert.equal(byName.persons, demoPersons.length + rosterPersons.length);
    assert.ok((byName.parties ?? 0) >= 1);
    assert.equal(byName.organs, 28);
    assert.equal(byName.terms, rosterTerms.length);
  });
});
