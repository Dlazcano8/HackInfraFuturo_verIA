import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  answerGeneralChat,
  parseMissionPlan,
  type ChatMessage,
  type GeneralToolCall,
  type SearchKbHit,
} from '@veria/agents';

function hit(partial: Partial<SearchKbHit> & Pick<SearchKbHit, 'sourceId' | 'content'>): SearchKbHit {
  return {
    chunkId: `${partial.sourceId}-0`,
    title: partial.title ?? partial.sourceId,
    url: partial.url ?? null,
    references: null,
    kind: partial.kind ?? 'news',
    authorityTier: partial.authorityTier ?? 3,
    publishedAt: null,
    score: 1,
    ...partial,
  };
}

test('parseMissionPlan busca en la KB cuando el planificador no devuelve JSON', () => {
  const plan = parseMissionPlan('no es json', '¿Cuánto subió FONASA?');
  assert.equal(plan.mission, '¿Cuánto subió FONASA?');
  assert.equal(plan.directReply, null);
  assert.deepEqual(plan.tools, [
    { tool: 'search_kb', query: '¿Cuánto subió FONASA?', personNames: [] },
  ]);
});

test('parseMissionPlan se queda con un saludo y no inventa tools', () => {
  const plan = parseMissionPlan(
    JSON.stringify({
      mission: 'Saludar al usuario',
      directReply: 'Hola. Preguntame sobre política chilena.',
      tools: [],
    }),
    'hola',
  );
  assert.equal(plan.directReply, 'Hola. Preguntame sobre política chilena.');
  assert.deepEqual(plan.tools, []);
});

test('responde un saludo sin consultar la base ni la web', async () => {
  const answer = await answerGeneralChat(
    { message: 'hola' },
    async () => assert.fail('un saludo no consulta tools'),
    async () =>
      JSON.stringify({
        mission: 'Saludar',
        directReply: 'Hola. Puedo revisar la base de VerIA o la web si lo activás.',
        tools: [],
      }),
    { search: async () => assert.fail('no web'), index: async () => assert.fail('no index') },
  );
  assert.equal(answer.claim, null);
  assert.equal(answer.verdict, null);
  assert.match(answer.reply, /Hola/);
  assert.deepEqual(answer.sources, []);
});

test('cumple la misión con la KB y no dispara Firecrawl', async () => {
  const source = hit({
    sourceId: 'dipres',
    title: 'DIPRES',
    url: 'https://www.dipres.gob.cl/tabla.xml',
    kind: 'ministry_doc',
    content: 'Variación nominal de 6,68 %.',
  });
  const seen: GeneralToolCall[] = [];
  const answer = await answerGeneralChat(
    { message: '¿Subió el presupuesto de FONASA?', history: [{ role: 'user', content: 'Hola' }] },
    async (calls) => {
      seen.push(...calls);
      return [source];
    },
    async (messages: ChatMessage[]) => {
      const input = JSON.parse(messages[1]!.content);
      if (messages[0]?.content.includes('planificador')) {
        assert.equal(input.history[0].content, 'Hola');
        return JSON.stringify({
          mission: 'Decir si subió el presupuesto de FONASA',
          directReply: null,
          tools: [{ tool: 'search_kb', query: 'presupuesto FONASA', personNames: [] }],
        });
      }
      assert.equal(input.mission, 'Decir si subió el presupuesto de FONASA');
      assert.equal(input.evidence[0].ref, 1);
      return JSON.stringify({
        fulfilled: true,
        reply: 'El presupuesto muestra una variación nominal de 6,68 %.',
        refs: [1],
        verdict: 'mostly_true',
      });
    },
    { search: async () => assert.fail('la KB ya cerró la misión'), index: async () => assert.fail('no index') },
  );
  assert.deepEqual(seen, [{ tool: 'search_kb', query: 'presupuesto FONASA', personNames: [] }]);
  assert.equal(answer.verdict, 'mostly_true');
  assert.equal(answer.webSearch, undefined);
  assert.deepEqual(answer.sources, [{ title: 'DIPRES', url: source.url }]);
});

test('si la base no alcanza, interpreta Firecrawl y cita la página usada', async () => {
  const webHit = hit({
    sourceId: 'firecrawl-abc',
    title: 'Nota',
    url: 'https://www.emol.com/nota/',
    content: 'La cifra oficial subió un 6,68 %.',
  });
  const indexed: string[] = [];
  const responses = [
    {
      mission: 'Saber si subió la cifra',
      directReply: null,
      tools: [{ tool: 'search_kb', query: 'cifra', personNames: [] }],
    },
    { fulfilled: false, reply: 'No lo sé con la base.', refs: [], verdict: null },
    {
      fulfilled: true,
      reply: 'La nota registra un alza de 6,68 %.',
      refs: [1],
      verdict: null,
    },
  ];
  const answer = await answerGeneralChat(
    { message: '¿Subió la cifra?' },
    async () => [],
    async () => JSON.stringify(responses.shift()),
    {
      search: async ({ sentence, pastSpeech }) => {
        assert.equal(sentence, 'Saber si subió la cifra');
        assert.equal(pastSpeech, false);
        return [webHit];
      },
      index: async (hits) => {
        indexed.push(...hits.map((item) => item.sourceId));
      },
    },
  );
  assert.equal(answer.webSearch, 'searched');
  assert.equal(answer.reply, 'La nota registra un alza de 6,68 %.');
  assert.deepEqual(indexed, ['firecrawl-abc']);
  assert.deepEqual(answer.sources, [{ title: 'Nota', url: webHit.url }]);
});

test('dice que no sabe cuando ni la base ni la web alcanzan', async () => {
  const responses = [
    {
      mission: 'Saber el dato',
      directReply: null,
      tools: [{ tool: 'search_kb', query: 'dato', personNames: [] }],
    },
    { fulfilled: false, reply: 'No lo sé: la base no tiene ese dato.', refs: [], verdict: null },
    { fulfilled: false, reply: 'Sigo sin saberlo con las páginas encontradas.', refs: [], verdict: null },
  ];
  let indexed = false;
  const answer = await answerGeneralChat(
    { message: '¿Cuál es el dato?' },
    async () => [],
    async () => JSON.stringify(responses.shift()),
    {
      search: async () => [hit({ sourceId: 'firecrawl-x', content: 'Texto que no responde.' })],
      index: async () => {
        indexed = true;
      },
    },
  );
  assert.equal(answer.webSearch, 'searched');
  assert.equal(answer.verdict, null);
  assert.equal(answer.reply, 'Sigo sin saberlo con las páginas encontradas.');
  assert.equal(indexed, false);
  assert.deepEqual(answer.sources, []);
});

test('marca la web como no disponible y conserva la respuesta de la base', async () => {
  const responses = [
    { mission: 'El dato', directReply: null, tools: [{ tool: 'search_kb', query: 'dato', personNames: [] }] },
    { fulfilled: false, reply: 'No lo sé con lo que hay indexado.', refs: [], verdict: null },
  ];
  const answer = await answerGeneralChat(
    { message: 'dato' },
    async () => [],
    async () => JSON.stringify(responses.shift()),
    { search: async () => { throw new Error('firecrawl down'); }, index: async () => assert.fail('no index') },
  );
  assert.equal(answer.webSearch, 'unavailable');
  assert.equal(answer.reply, 'No lo sé con lo que hay indexado.');
});

test('no acepta una respuesta factual sin fragmentos y pasa a la web', async () => {
  const responses = [
    { mission: 'La cifra', directReply: null, tools: [{ tool: 'search_kb', query: 'cifra', personNames: [] }] },
    { fulfilled: true, reply: 'Subió un 10 %.', refs: [], verdict: 'true' },
  ];
  let searched = false;
  const answer = await answerGeneralChat(
    { message: '¿subió?' },
    async () => [],
    async () => JSON.stringify(responses.shift()),
    {
      search: async () => {
        searched = true;
        return [];
      },
      index: async () => assert.fail('no index'),
    },
  );
  assert.equal(searched, true);
  assert.equal(answer.reply, 'No tengo información suficiente para responder eso.');
  assert.equal(answer.verdict, null);
});
