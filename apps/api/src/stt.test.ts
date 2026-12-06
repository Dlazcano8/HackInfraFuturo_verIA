import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import type { Env } from './env.js';
import { buildSttTokenRequest, STT_MODEL_ID, sttSocketUrl } from './stt.js';

const baseEnv: Env = {
  NODE_ENV: 'test',
  PORT: 3001,
  VERIA_DATA_SOURCE: 'files',
  CORS_ORIGIN: 'http://localhost:5173',
  LLM_PROVIDER: 'mistral',
  EMBEDDING_PROVIDER: 'placeholder',
};

describe('speech-to-text token', () => {
  it('asks ElevenLabs for a realtime scribe token and keeps the key out of the URL', () => {
    const apiKey = 'xi-test-secret';
    const request = buildSttTokenRequest(apiKey);
    assert.equal(request.url, 'https://api.elevenlabs.io/v1/single-use-token/realtime_scribe');
    assert.equal(request.url.includes(apiKey), false);
    assert.equal(new Headers(request.init.headers).get('xi-api-key'), apiKey);

    const socket = sttSocketUrl('single-use-token');
    assert.equal(socket.includes(apiKey), false);
    assert.equal(socket.includes('model_id=scribe_v3_live'), true);
    assert.equal(socket.includes('commit_strategy=turn_prediction'), true);
    assert.equal(socket.includes('vad_silence_threshold_secs=1.5'), true);
    assert.equal(socket.includes('language_code=es'), true);
    assert.equal(STT_MODEL_ID, 'scribe_v3_live');
  });
});

describe('POST /stt/token', () => {
  let app: FastifyInstance;

  before(async () => {
    app = await buildApp(
      { ...baseEnv, ELEVENLABS_API_KEY: 'xi-test-secret' },
      {
        fetch: async () =>
          new Response(JSON.stringify({ token: 'sut_demo' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      },
    );
    await app.ready();
  });

  after(async () => {
    await app.close();
  });

  it('returns only the single-use token', async () => {
    const res = await app.inject({ method: 'POST', url: '/stt/token' });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { token: 'sut_demo' });
    assert.equal(JSON.stringify(res.json()).includes('xi-test-secret'), false);
  });
});

it('POST /stt/token returns 503 when the API key is missing', async () => {
  const app = await buildApp(baseEnv, {
    fetch: async () => {
      throw new Error('fetch should not run');
    },
  });
  try {
    const res = await app.inject({ method: 'POST', url: '/stt/token' });
    assert.equal(res.statusCode, 503);
    assert.equal(String(res.json().error).includes('ELEVENLABS_API_KEY'), true);
  } finally {
    await app.close();
  }
});

it('POST /stt/token redacts the API key from an upstream error', async () => {
  const app = await buildApp(
    { ...baseEnv, ELEVENLABS_API_KEY: 'xi-test-secret' },
    {
      fetch: async () => new Response('bad xi-test-secret', { status: 401 }),
    },
  );
  try {
    const res = await app.inject({ method: 'POST', url: '/stt/token' });
    assert.equal(res.statusCode, 502);
    const body = res.json() as { error: string };
    assert.equal(body.error.includes('xi-test-secret'), false);
    assert.equal(body.error.includes('[redacted]'), true);
  } finally {
    await app.close();
  }
});
