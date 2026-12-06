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

test('searches the web when chat evidence is incomplete and indexes cited pages', async () => {
  const webHit: SearchKbHit = {
    sourceId: 'web-news',
    chunkId: 'web-news-0',
    title: 'Nota sobre el aumento',
    url: 'https://www.emol.com/nota/',
    references: null,
    kind: 'news',
    authorityTier: 2,
    publishedAt: null,
    content: 'La cifra oficial subió un 6,68 %.',
    score: 0,
  };
  const indexed: string[] = [];
  const responses = [
    { claim: 'La cifra subió.', followUp: false },
    {
      label: 'true',
      confidence: 0.9,
      rationale: 'La nota registra el aumento.',
      evidenceSourceIds: ['S1'],
    },
  ];
  const answer = await verifyChatMessage(
    { message: '¿Subió la cifra?', profile: 'Persona de Prueba' },
    async () => [],
    async () => JSON.stringify(responses.shift()),
    {
      search: async ({ sentence, speakerName }) => {
        assert.match(sentence, /cifra/);
        assert.equal(speakerName, 'Persona de Prueba');
        return [webHit];
      },
      index: async (hits) => {
        indexed.push(...hits.map(({ sourceId }) => sourceId));
      },
    },
  );
  assert.equal(answer.verdict, 'true');
  assert.equal(answer.webSearch, 'searched');
  assert.deepEqual(indexed, ['web-news']);
  assert.deepEqual(answer.sources, [{ title: webHit.title, url: webHit.url }]);
});

test('skips Firecrawl in chat when the KB already backs the claim', async () => {
  const source: SearchKbHit = {
    sourceId: 'kb-1',
    chunkId: 'kb-1-0',
    title: 'Fuente KB',
    url: 'https://www.bcn.cl/ley',
    references: null,
    kind: 'law',
    authorityTier: 5,
    publishedAt: null,
    content: 'La norma fija el aumento.',
    score: 1,
  };
  const answer = await verifyChatMessage(
    { message: '¿Subió?' },
    async () => [source],
    async (messages) => {
      if (messages[0]?.content.includes('Identifica')) {
        return JSON.stringify({ claim: 'La cifra subió.', followUp: false });
      }
      return JSON.stringify({
        label: 'true',
        confidence: 0.95,
        rationale: 'La norma lo confirma.',
        evidenceSourceIds: ['S1'],
      });
    },
    {
      search: async () => assert.fail('backed chat answers must skip Firecrawl'),
      index: async () => assert.fail('no web fragment to index'),
    },
  );
  assert.equal(answer.verdict, 'true');
  assert.equal(answer.webSearch, undefined);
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

test('answers a profile question with an attributed source and no fact-check verdict', async () => {
  const profile = 'José Carlos Meza Pereira';
  const post: SearchKbHit = {
    sourceId: 'post-meza',
    chunkId: 'post-meza-0',
    title: 'José Carlos Meza Pereira · Votación del proyecto antipitutos',
    url: 'https://x.com/JoseMezaPereira/status/1904301016029303198',
    references: null,
    kind: 'social_post',
    authorityTier: 2,
    publishedAt: new Date('2025-03-24'),
    content: 'Meza mencionó a Kast como autor del proyecto.',
    score: 1,
  };
  let call = 0;
  const answer = await verifyChatMessage(
    { message: '¿Qué dijo de Kast?', profile, namedPeople: ['José Antonio Kast Rist'] },
    async (query) => {
      assert.match(query, /Meza.*Kast/);
      return [post];
    },
    async (messages) => {
      const context = JSON.parse(messages[1]!.content);
      assert.equal(context.profile, profile);
      if (++call === 1) {
        return JSON.stringify({
          claim: '¿Qué dijo José Carlos Meza sobre José Antonio Kast?',
          informational: true,
        });
      }
      assert.equal(context.evidence[0].kind, 'social_post');
      if (call === 2) return 'Meza mencionó el proyecto.'; // The provider can return prose instead of JSON.
      assert.match(messages[2]!.content, /solo con el objeto JSON/);
      return JSON.stringify({
        label: 'true',
        confidence: 0.9,
        rationale: 'Meza mencionó a Kast como autor del proyecto antipitutos.',
        evidenceSourceIds: ['S1'],
      });
    },
  );
  assert.equal(answer.verdict, null);
  assert.deepEqual(answer.sources, [{ title: post.title, url: post.url }]);
});

test('cites a saved declaration in a profile inference even if it has no public URL', async () => {
  const statement: SearchKbHit = {
    sourceId: 'statement-1',
    chunkId: 'statement-1-0',
    title: 'Declaración de Persona de Prueba',
    url: null,
    references: null,
    kind: 'statement',
    authorityTier: 2,
    publishedAt: null,
    content: 'Respaldaría un límite a la contratación de familiares.',
    score: 1,
  };
  const responses = [
    { claim: '¿Apoyaría Persona de Prueba una versión nueva de la propuesta?', followUp: false },
    {
      conclusion: 'Podría apoyarla si mantiene el mismo límite, que respaldó en su declaración.',
      missingEvidence: 'El texto de la nueva propuesta y su postura expresa.',
      refs: [1],
    },
  ];
  const answer = await verifyChatMessage(
    { message: '¿Apoyaría una versión nueva?', profile: 'Persona de Prueba' },
    async () => [statement],
    async () => JSON.stringify(responses.shift()),
  );
  assert.equal(answer.verdict, 'unverifiable');
  assert.ok(answer.inference);
  assert.deepEqual(answer.sources, [{ title: statement.title, url: null }]);
});
