import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyChatMessage, type ChatMessage, type SearchKbHit } from '@veria/agents';

test('grounds a follow-up on the previous claim and returns both cited official URLs', async () => {
  const previousClaim = 'El presupuesto inicial de FONASA subió un 10 %.';
  const message = '¿De dónde sale ese número?';
  const source: SearchKbHit = {
    sourceId: 'dipres',
    chunkId: 'dipres-0',
    title: 'DIPRES',
    url: 'https://www.dipres.gob.cl/tabla-2026.xml',
    references: [
      { year: 2025, url: 'https://www.dipres.gob.cl/tabla-2025.xml' },
      { year: 2026, url: 'https://www.dipres.gob.cl/tabla-2026.xml' },
    ],
    kind: 'ministry_doc',
    authorityTier: 5,
    publishedAt: null,
    content: 'Comparación nominal: 6,68 %.',
    score: 1,
  };
  const retrieve = async (query: string) => {
    assert.equal(query, previousClaim);
    return [source];
  };
  let calls = 0;
  const runChat = async (messages: ChatMessage[]) => {
    const input = JSON.parse(messages[1]!.content);
    if (calls++ === 0) {
      assert.equal(input.previousClaim, previousClaim);
      return JSON.stringify({ claim: message, followUp: true });
    }
    assert.equal(input.followUp, message);
    assert.equal(input.claim, previousClaim);
    return JSON.stringify({
      label: 'false',
      rationale: 'La comparación da 6,68 %.',
      confidence: 1,
      evidenceSourceIds: ['S1'],
    });
  };
  const answer = await verifyChatMessage({ message, previousClaim }, retrieve, runChat);
  assert.equal(answer.verdict, 'false');
  assert.equal(answer.claim, previousClaim);
  assert.deepEqual(
    answer.sources.map(({ url }) => url),
    ['https://www.dipres.gob.cl/tabla-2025.xml', 'https://www.dipres.gob.cl/tabla-2026.xml'],
  );
});

test('returns an unverifiable verdict with no citations when the KB is empty', async () => {
  let calls = 0;
  const answer = await verifyChatMessage(
    { message: '¿Subió la cifra?' },
    async () => [],
    async () => {
      calls++;
      return JSON.stringify({ claim: 'La cifra subió.', followUp: false });
    },
  );
  assert.equal(answer.verdict, 'unverifiable');
  assert.deepEqual(answer.sources, []);
  assert.equal(calls, 1);
  assert.equal(answer.inference, undefined);
});

test('shows a cited inference for a new natural question when evidence is partial', async () => {
  const claim = '¿Podrá FONASA financiar más prestaciones después del aumento de presupuesto?';
  const hit: SearchKbHit = {
    sourceId: 'dipres',
    chunkId: 'dipres-0',
    title: 'DIPRES',
    url: 'https://www.dipres.gob.cl/tabla.xml',
    references: null,
    kind: 'ministry_doc',
    authorityTier: 5,
    publishedAt: null,
    content: 'Variación nominal de 6,68 %.',
    score: 1,
  };
  const responses = [
    { claim, followUp: false },
    { label: 'unverifiable', confidence: 0, rationale: 'Faltan datos.', evidenceSourceIds: [] },
    {
      conclusion: 'El aumento nominal podría permitir financiar más prestaciones.',
      missingEvidence: 'Costo unitario y presupuesto efectivamente ejecutado.',
      refs: [1],
    },
  ];
  const input = { message: '¿Y podrán financiar más prestaciones?', previousClaim: 'Subió 10 %.' };
  const answer = await verifyChatMessage(
    input,
    async (query) => {
      assert.equal(query, claim);
      return [hit];
    },
    async () => JSON.stringify(responses.shift()),
  );
  assert.equal(answer.claim, claim);
  assert.equal(answer.verdict, 'unverifiable');
  assert.ok(answer.inference?.missingEvidence.includes('Costo unitario'));
  assert.deepEqual(answer.sources, [{ title: hit.title, url: hit.url }]);
});
