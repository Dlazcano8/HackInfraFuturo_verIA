import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { verificationChatResponseSchema } from '@veria/shared';
import { buildApp } from './app.js';
import {
  CONVERGENCE_QUESTION,
  convergenceDemoAnswer,
  isConvergenceQuestion,
} from './convergence-demo.js';

describe('convergence demo', () => {
  it('reconoce la sugerencia aunque cambien tildes o puntuación', () => {
    assert.equal(isConvergenceQuestion(CONVERGENCE_QUESTION), true);
    assert.equal(isConvergenceQuestion(`  ${CONVERGENCE_QUESTION.replace('pais', 'país')}  `), true);
    assert.equal(isConvergenceQuestion('¿Quién tiene más inasistencias en el Senado?'), false);
  });

  it('responde que el tema es la rebaja de penas a condenados por menores y cita las fuentes', () => {
    const answer = verificationChatResponseSchema.parse(convergenceDemoAnswer());
    assert.match(answer.reply, /rebaja de penas a condenados por menores/);
    assert.match(answer.reply, /cerrar el beneficio/);
    assert.match(answer.reply, /18779-07/);
    assert.equal(answer.verdict, null);
    assert.ok(answer.sources.every((source) => source.url?.startsWith('https://')));
  });
});

it('POST /chat entrega la convergencia sin consultar la base ni el modelo', async () => {
  const app = await buildApp({
    NODE_ENV: 'test',
    PORT: 3001,
    VERIA_DATA_SOURCE: 'files',
    CORS_ORIGIN: 'http://localhost:5173',
    LLM_PROVIDER: 'velum',
    EMBEDDING_PROVIDER: 'placeholder',
  });
  try {
    const started = Date.now();
    const response = await app.inject({
      method: 'POST',
      url: '/chat',
      payload: { message: CONVERGENCE_QUESTION, mode: 'general', allowWebSearch: true },
    });
    assert.ok(Date.now() - started >= 1800);
    assert.equal(response.statusCode, 200);
    const body = verificationChatResponseSchema.parse(response.json());
    assert.match(body.reply, /rebaja de penas a condenados por menores/);
    assert.equal(body.verdict, null);
    assert.equal(body.webSearch, undefined);
  } finally {
    await app.close();
  }
});
