import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  attendanceEvidence,
  getAttendance,
  parseAttendanceRankQuery,
  rankAttendance,
} from '@veria/agents';
import { readCongressAttendance } from '@veria/db';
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

describe('congress attendance catalog', () => {
  it('covers every deputy and senator with a ficha pública page', async () => {
    const rows = await readCongressAttendance();
    assert.equal(rows.length, 205);
    assert.equal(rows.filter((row) => row.role === 'diputado').length, 155);
    assert.equal(rows.filter((row) => row.role === 'senador').length, 50);
    assert.ok(rows.every((row) => row.sourceUrl.includes('fichapublica.cl')));
  });

  it('exposes Romero’s attendance through the tool', async () => {
    const row = await getAttendance({ personId: '672c0819-ddcd-5c17-8947-3662f54eba7e' });
    assert.ok(row);
    assert.equal(row.nombre, 'Agustín Romero Leiva');
    assert.ok(row.computable >= row.present);
    const evidence = attendanceEvidence(row);
    assert.equal(evidence.kind, 'serve_record');
    assert.match(evidence.content, /Presente/);
  });

  it('parses a ranking question about unjustified absences last month', () => {
    const query = parseAttendanceRankQuery(
      'cuál es el diputado con más inasistencias injustificadas el último mes',
    );
    assert.deepEqual(query, {
      role: 'diputado',
      chamber: 'camara',
      metric: 'absent',
      scope: { kind: 'latest_month' },
      limit: 8,
    });
    assert.equal(
      parseAttendanceRankQuery('¿Quién tiene más inasistencias en el Senado?')?.role,
      'senador',
    );
  });

  it('ranks deputies by unjustified absences in the latest indexed month', async () => {
    const rows = await readCongressAttendance();
    const ranked = rankAttendance(rows, {
      role: 'diputado',
      chamber: 'camara',
      metric: 'absent',
      scope: { kind: 'latest_month' },
      limit: 3,
    });
    assert.equal(ranked.length, 3);
    assert.ok(ranked[0]!.month);
    assert.ok(ranked[0]!.value >= ranked[1]!.value);
    assert.ok(ranked.some((item) => item.row.nombre.includes('Celis') || item.row.nombre.includes('Mulet')));
  });
});

describe('GET /politicos/:id/asistencias', () => {
  it('returns the indexed attendance for a deputy', async () => {
    const app = await buildApp(env);
    try {
      const response = await app.inject({
        url: '/politicos/672c0819-ddcd-5c17-8947-3662f54eba7e/asistencias',
      });
      assert.equal(response.statusCode, 200);
      assert.equal(response.json().nombre, 'Agustín Romero Leiva');
      assert.ok(response.json().months.length > 0);
    } finally {
      await app.close();
    }
  });

  it('returns 404 when the person has no attendance record', async () => {
    const app = await buildApp(env);
    try {
      const response = await app.inject({
        url: '/politicos/11111111-1111-1111-1111-111111111111/asistencias',
      });
      assert.equal(response.statusCode, 404);
    } finally {
      await app.close();
    }
  });
});
