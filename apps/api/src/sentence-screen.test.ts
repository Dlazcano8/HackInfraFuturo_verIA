import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classifySentence, screenSentence } from '@veria/agents';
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

describe('screenSentence', () => {
  it('ignores an opinion without asking for a source', async () => {
    let calls = 0;
    const result = await screenSentence('Me parece que el gobierno lo hizo mal.', async () => {
      calls += 1;
      return '{"checkable": false}';
    });
    assert.deepEqual(result, { checkable: false });
    assert.equal(calls, 1);
  });

  it('asks which source should hold a checkable claim', async () => {
    const prompts: string[] = [];
    const budgets: number[] = [];
    const result = await screenSentence(
      'El presupuesto de FONASA subió un 10 por ciento.',
      async (messages, options) => {
        prompts.push(messages[0]?.content ?? '');
        budgets.push(options?.maxTokens ?? 0);
        if (prompts.length === 1) return '{"checkable": true}';
        return '{"source": "Ley de Presupuestos, DIPRES"}';
      },
    );
    assert.equal(prompts.length, 2);
    assert.ok(budgets.every((budget) => budget >= 4096));
    assert.equal(prompts[1]?.includes('fuente'), true);
    assert.deepEqual(result, { checkable: true, source: 'Ley de Presupuestos, DIPRES' });
  });

  it('marks a universal always claim as checkable without the model', async () => {
    let calls = 0;
    const checkable = await classifySentence('Yo siempre he apoyado una sola bandera.', async () => {
      calls += 1;
      return '{"checkable": false}';
    });
    assert.equal(checkable, true);
    assert.equal(calls, 0);
  });

  it('marks a denial of a past remark as checkable without the model', async () => {
    let calls = 0;
    const checkable = await classifySentence(
      'No, si yo nunca he dicho que estemos en una dictadura gay.',
      async () => {
        calls += 1;
        return '{"checkable": false}';
      },
    );
    assert.equal(checkable, true);
    assert.equal(calls, 0);
  });

  it('does not call the model for a blank sentence', async () => {
    let calls = 0;
    const result = await screenSentence('   ', async () => {
      calls += 1;
      return '{"checkable": true}';
    });
    assert.deepEqual(result, { checkable: false });
    assert.equal(calls, 0);
  });
});

describe('POST /sentences/screen', () => {
  it('returns the screen result', async () => {
    const app = await buildApp(env, {
      screenSentence: async () => ({ checkable: true, source: 'Sesión de la Cámara' }),
    });
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/sentences/screen',
        payload: { text: 'La Cámara aprobó el proyecto.' },
      });
      assert.equal(res.statusCode, 200);
      assert.deepEqual(res.json(), { checkable: true, source: 'Sesión de la Cámara' });
    } finally {
      await app.close();
    }
  });

  it('reports a checkable sentence before the source is chosen', async () => {
    const app = await buildApp(env, {
      classifySentence: async () => true,
      suggestSentenceSource: async () => 'Ley de Presupuestos',
    });
    try {
      const check = await app.inject({
        method: 'POST',
        url: '/sentences/check',
        payload: { text: 'El presupuesto de FONASA subió.' },
      });
      assert.equal(check.statusCode, 200);
      assert.deepEqual(check.json(), { checkable: true });

      const source = await app.inject({
        method: 'POST',
        url: '/sentences/source',
        payload: { text: 'El presupuesto de FONASA subió.' },
      });
      assert.equal(source.statusCode, 200);
      assert.deepEqual(source.json(), { source: 'Ley de Presupuestos' });
    } finally {
      await app.close();
    }
  });

  it('rejects an empty sentence', async () => {
    const app = await buildApp(env, {
      screenSentence: async () => {
        throw new Error('should not run');
      },
    });
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/sentences/screen',
        payload: { text: '   ' },
      });
      assert.equal(res.statusCode, 400);
    } finally {
      await app.close();
    }
  });
});
