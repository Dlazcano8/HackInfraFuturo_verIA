import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assembleChatEvidence, declarationTitle, personIdsNamed } from '@veria/agents';
import { mergeHits, type StatementHit } from '@veria/db';
import { buildApp } from './app.js';
import type { Env } from './env.js';

const env: Env = {
  NODE_ENV: 'test',
  PORT: 3001,
  VERIA_DATA_SOURCE: 'files',
  CORS_ORIGIN: 'http://localhost:5173',
  LLM_PROVIDER: 'mistral',
  EMBEDDING_PROVIDER: 'placeholder',
};

const boric = { id: '672c0819-ddcd-5c17-8947-3662f54eba7e', nombre: 'Gabriel Boric Font' };

describe('personIdsNamed', () => {
  it('matches a surname inside a question and ignores particles', () => {
    assert.deepEqual(personIdsNamed('¿Qué dijo Boric sobre Fonasa?', [boric]), [boric.id]);
    assert.deepEqual(personIdsNamed('de la y', [boric]), []);
  });
});

describe('chat evidence order', () => {
  const statement = { chunkId: 's1' };
  const news = { chunkId: 'n1' };

  it('puts the politician statements ahead of the news', () => {
    assert.deepEqual(
      assembleChatEvidence({ mode: 'politico', statements: [statement], news: [news] }).map((hit) => hit.chunkId),
      ['s1', 'n1'],
    );
  });

  it('keeps news ahead when the general chat only adds a named statement', () => {
    assert.deepEqual(
      assembleChatEvidence({ mode: 'general', statements: [statement], news: [news] }).map((hit) => hit.chunkId),
      ['n1', 's1'],
    );
  });
});

describe('declarationTitle', () => {
  it('names the speaker', () => {
    const title = declarationTitle('Gabriel Boric Font', new Date('2026-12-06T03:00:00.000Z'));
    assert.equal(title.startsWith('Declaración de Gabriel Boric Font — '), true);
  });
});

describe('mergeHits', () => {
  it('keeps the text hit when the vector search repeats it', () => {
    const hit = { chunkId: 'a' } as StatementHit;
    assert.deepEqual(mergeHits([hit], [{ ...hit, score: 0.2 }], 5), [hit]);
  });
});

describe('POST /declarations', () => {
  it('stores one new declaration and returns its title', async () => {
    const seen: string[][] = [];
    const app = await buildApp(env, {
      saveDeclaration: async (input) => {
        seen.push(input.sentences);
        return { id: 'decl-1', title: `Declaración de ${input.nombre}` };
      },
    });
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/declarations',
        payload: {
          personId: boric.id,
          nombre: 'Gabriel Boric Font',
          cargo: 'Presidente',
          sentences: ['El presupuesto de FONASA subió.'],
        },
      });
      assert.equal(res.statusCode, 200);
      assert.equal(res.json().title, 'Declaración de Gabriel Boric Font');
      assert.deepEqual(seen, [['El presupuesto de FONASA subió.']]);
    } finally {
      await app.close();
    }
  });

  it('rejects a declaration without sentences', async () => {
    const app = await buildApp(env, {
      saveDeclaration: async () => {
        throw new Error('should not run');
      },
    });
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/declarations',
        payload: { personId: boric.id, nombre: 'Gabriel Boric Font', cargo: 'Presidente', sentences: [] },
      });
      assert.equal(res.statusCode, 400);
    } finally {
      await app.close();
    }
  });
});
