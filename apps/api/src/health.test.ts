import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import type { Env } from './env.js';

describe('GET /health', () => {
  let app: FastifyInstance;

  before(async () => {
    const env: Env = {
      NODE_ENV: 'test',
      PORT: 3001,
      DATABASE_URL: 'postgresql://veria:veria@localhost:5432/veria',
      VERIA_DATA_SOURCE: 'files',
      CORS_ORIGIN: 'http://localhost:5173',
      LLM_PROVIDER: 'mistral',
      EMBEDDING_PROVIDER: 'placeholder',
    };
    app = await buildApp(env);
    await app.ready();
  });

  after(async () => {
    await app.close();
  });

  it('responds 200 with status ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { status: 'ok', service: 'veria-api' });
  });
});
