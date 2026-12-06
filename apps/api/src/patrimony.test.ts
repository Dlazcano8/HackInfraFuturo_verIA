import assert from 'node:assert/strict';
import { test } from 'node:test';
import { patrimonyDeclarationSchema } from '@veria/shared';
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
const personId = '92815eed-c1c2-5cbe-93d7-350a85f99018';

test('GET patrimonio returns the latest declaration only for the requested politician', async () => {
  const declaration = patrimonyDeclarationSchema.parse({
    personId,
    nombre: 'Diputado de Prueba',
    role: 'diputado',
    date: '2026-09-01',
    declarationId: '42',
    type: 'RECTIFICACIÓN VOLUNTARIA',
    officialUrl: 'https://www.infoprobidad.cl/Declaracion/Declaracion?ID=42',
    sourceUrl: 'https://fichapublica.cl/persona/diputado-de-prueba/patrimonio',
    summary: { properties: 0, vehicles: 0, companies: 1, debt: null },
    categories: [
      {
        id: 'ACCION_DERECHO',
        label: 'Acciones y derechos',
        items: [{ title: 'Sociedad de Prueba' }],
      },
    ],
  });
  const app = await buildApp(env, {
    findPersonPatrimony: async (id) => (id === personId ? declaration : null),
  });
  try {
    const ok = await app.inject({ url: `/politicos/${personId}/patrimonio` });
    assert.equal(ok.statusCode, 200);
    assert.deepEqual(ok.json(), declaration);
    const absent = await app.inject({
      url: '/politicos/22222222-2222-2222-2222-222222222222/patrimonio',
    });
    assert.equal(absent.statusCode, 404);
    const invalid = await app.inject({ url: '/politicos/desconocido/patrimonio' });
    assert.equal(invalid.statusCode, 400);
  } finally {
    await app.close();
  }
});
