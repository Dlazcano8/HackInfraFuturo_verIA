import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import { billEvidence, profileBillVotes } from '@veria/db';
import { billSchema, groupBillBallots } from '@veria/shared';

const roster = '92815eed-c1c2-5cbe-93d7-350a85f99018';
const bills = async () =>
  billSchema
    .array()
    .parse(
      JSON.parse(
        await fs.readFile(
          new URL('../../../data/processed/proyectos-cl.json', import.meta.url),
          'utf8',
        ),
      ),
    );

test('el mismo voto nominal se puede ver por persona, partido y en evidencia del chat', async () => {
  const projects = await bills();
  const personal = profileBillVotes(projects, (ballot) => ballot.personId === roster);
  const meza = personal.find(({ vote }) => vote.id === 'camara-91820');
  assert.equal(meza?.ballots[0]?.option, 'A favor');
  const party = profileBillVotes(projects, (ballot) => ballot.partyCode === 'PREP');
  const group = party.find(({ vote }) => vote.id === 'camara-91820');
  assert(group);
  assert(groupBillBallots(group.ballots)[0]?.members.some(({ personId }) => personId === roster));
  const hits = billEvidence(projects, '¿Cómo votó Meza en el boletín 16.397-15?', [roster]);
  const exact = hits.find(({ sourceId }) => sourceId === 'votacion-camara-91820');
  assert.match(exact?.content ?? '', /José Carlos Meza Pereira: Afirmativo/);
  assert.equal(exact?.url, meza?.vote.url);
  assert(!hits.some(({ content }) => content.includes('18189-14')));
});

test('un proyecto sin votos y una consulta sobre otro boletín no crean evidencia nominal', async () => {
  const projects = await bills();
  assert.deepEqual(billEvidence(projects, '¿Cómo votó en el boletín 11111-11?', [roster]), []);
  const hits = billEvidence(projects, '¿Cómo votó en el boletín 18912-07?', [roster]);
  assert(hits.some(({ content }) => content.includes('Sin votaciones nominales')));
  assert(!hits.some(({ sourceId }) => sourceId.startsWith('votacion-')));
});

test('acota la evidencia de un voto al Senado y conserva el desglose cuando piden el partido', async () => {
  const projects = await bills();
  const senate = billEvidence(projects, '¿Cuántos votos a favor tuvo en el Senado el 18189-14?');
  assert(senate.some(({ sourceId, content }) => sourceId === 'votacion-senado-2394' && content.includes('44 a favor')));
  assert(!senate.some(({ sourceId }) => sourceId.startsWith('votacion-camara-')));
  assert(!senate.some(({ content }) => content.includes('agrupados por partido')));
  const party = billEvidence(projects, '¿Cómo votó el Partido Republicano en el 16397-15?');
  assert(party.some(({ content }) => content.includes('agrupados por partido') && content.includes('(PREP)')));
});
