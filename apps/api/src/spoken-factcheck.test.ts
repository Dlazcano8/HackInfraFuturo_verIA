import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  claimsAttendance,
  claimsUniversal,
  factcheckSpokenSentence,
  parseSentencePlan,
  type SearchKbHit,
} from '@veria/agents';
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

const hit: SearchKbHit = {
  sourceId: 'ley-21561-dt-01',
  chunkId: 'ley-21561-dt-01-0',
  title: 'Ley 21.561 — artículo primero transitorio',
  url: 'https://www.bcn.cl/leychile/navegar?idNorma=1191554',
  references: null,
  kind: 'law',
  authorityTier: 5,
  publishedAt: null,
  content: '44 horas al primer año, 42 al tercer año y 40 al quinto.',
  score: 1,
};

describe('parseSentencePlan', () => {
  it('keeps several indexed kinds and drops an unknown one', () => {
    assert.deepEqual(parseSentencePlan('{"checkable": true, "kinds": ["law", "statement", "wiki"]}'), {
      checkable: true,
      kinds: ['law', 'statement'],
      pastSpeech: false,
    });
  });

  it('adds the speaker’s statements and posts when the sentence refers to something they said', () => {
    assert.deepEqual(parseSentencePlan('{"checkable": true, "kinds": ["news"], "pastSpeech": true}'), {
      checkable: true,
      kinds: ['news', 'statement', 'social_post'],
      pastSpeech: true,
    });
  });

  it('treats an opinion as not checkable', () => {
    assert.deepEqual(parseSentencePlan('{"checkable": false}'), { checkable: false });
  });

  it('detects an attendance claim', () => {
    assert.equal(claimsAttendance('Yo he asistido a todas las sesiones de la Cámara, el 100%.'), true);
    assert.equal(claimsAttendance('Créanme.'), false);
  });

  it('detects a universal always or never claim', () => {
    assert.equal(claimsUniversal('Yo siempre he dicho que en Chile solo se iza una bandera.'), true);
    assert.equal(claimsUniversal('No, si yo nunca he dicho que estemos en una dictadura gay.'), true);
    assert.equal(claimsUniversal('Yo dije que La Moneda se rindió a la dictadura gay.'), false);
  });
});

describe('factcheckSpokenSentence', () => {
  it('does not search when the sentence is not checkable', async () => {
    let retrieved = 0;
    const result = await factcheckSpokenSentence('Muchas gracias.', async () => {
      retrieved += 1;
      return [];
    }, async () => '{"checkable": false}');
    assert.deepEqual(result, { checkable: false });
    assert.equal(retrieved, 0);
  });

  it('searches only the chosen kinds and returns the cited source with a score', async () => {
    const seen: string[][] = [];
    const result = await factcheckSpokenSentence(
      'La jornada baja a 40 horas al quinto año.',
      async (kinds) => {
        seen.push(kinds);
        return [hit];
      },
      async (messages) => {
        const system = messages[0]?.content ?? '';
        if (system.includes('factchecable')) return '{"checkable": true, "kinds": ["law"]}';
        return JSON.stringify({
          label: 'true',
          confidence: 0.86,
          rationale: 'El artículo transitorio fija 40 horas al quinto año.',
          evidenceSourceIds: ['S1'],
        });
      },
    );
    assert.deepEqual(seen, [['law']]);
    assert.equal(result.checkable, true);
    if (!result.checkable) return;
    assert.equal(result.score, 86);
    assert.equal(result.label, 'true');
    assert.deepEqual(result.sources, [
      {
        title: hit.title,
        url: hit.url,
        kind: 'law',
      },
    ]);
  });

  it('reports that a past remark does not appear when that speaker has no matching record', async () => {
    const seen: string[][] = [];
    let calls = 0;
    const result = await factcheckSpokenSentence(
      'Yo dije que La Moneda se rindió a la dictadura gay.',
      async (kinds) => {
        seen.push(kinds);
        return [];
      },
      async () => {
        calls += 1;
        return '{"checkable": true, "kinds": ["news"], "pastSpeech": true}';
      },
    );
    assert.deepEqual(seen, [['news', 'statement', 'social_post']]);
    assert.equal(calls, 1);
    assert.equal(result.checkable, true);
    if (!result.checkable) return;
    assert.equal(result.label, 'false');
    assert.match(result.rationale, /declaraciones/);
    assert.deepEqual(result.sources, []);
  });

  it('checks an attendance claim against that speaker’s own record', async () => {
    const seen: string[][] = [];
    const result = await factcheckSpokenSentence(
      'Yo he asistido a todas las sesiones de la Cámara, el 100%.',
      async (kinds) => {
        seen.push(kinds);
        return [
          {
            ...hit,
            sourceId: 'asistencia-b7caa8d7-edc4-548f-be6d-81f7c67aeb2b',
            kind: 'serve_record',
            title: 'Asistencia · Benjamín Israel Lorca Inzunza',
            url: 'https://fichapublica.cl/persona/benjamin-lorca-inzunza/asistencia',
            content:
              'Presente en 100 de 105 sesiones computables (95,2%). Ausente con justificación: 5. Ausente sin justificación: 0.',
          },
        ];
      },
      async (messages) => {
        const system = messages[0]?.content ?? '';
        if (system.includes('factchecable')) return '{"checkable": false}';
        return JSON.stringify({
          label: 'false',
          confidence: 0.93,
          rationale: 'El registro muestra 95,2% de asistencia, no el 100% afirmado.',
          evidenceSourceIds: ['S1'],
        });
      },
      'Benjamín Israel Lorca Inzunza',
    );
    assert.deepEqual(seen, [['serve_record']]);
    assert.equal(result.checkable, true);
    if (!result.checkable) return;
    assert.equal(result.label, 'false');
    assert.match(result.rationale, /95/);
  });

  it('checks a denial of a past remark even when the planner rejects it', async () => {
    const seen: string[][] = [];
    const result = await factcheckSpokenSentence(
      'No, si yo nunca he dicho que estemos en una dictadura gay.',
      async (kinds) => {
        seen.push(kinds);
        return [];
      },
      async () => '{"checkable": false}',
    );
    assert.deepEqual(seen, [['statement', 'social_post']]);
    assert.equal(result.checkable, true);
    if (!result.checkable) return;
    assert.equal(result.label, 'unverifiable');
    assert.match(result.rationale, /incompleta/);
    assert.equal(result.score, 0);
  });

  it('leaves “siempre he dicho” incomplete when nothing indexed contradicts it', async () => {
    let calls = 0;
    const result = await factcheckSpokenSentence(
      'Yo siempre he dicho que en Chile solo se iza una bandera.',
      async () => [],
      async () => {
        calls += 1;
        return '{"checkable": true, "kinds": ["statement"], "pastSpeech": true}';
      },
    );
    assert.equal(calls, 1);
    assert.equal(result.checkable, true);
    if (!result.checkable) return;
    assert.equal(result.label, 'unverifiable');
    assert.match(result.rationale, /contradiga directamente/);
    assert.deepEqual(result.sources, []);
  });

  it('does not turn a universal claim false just because the judge finds no support', async () => {
    const result = await factcheckSpokenSentence(
      'Yo siempre he dicho que en Chile solo se iza una bandera.',
      async () => [
        {
          ...hit,
          sourceId: 'decl-otra',
          kind: 'statement',
          title: 'Otra declaración',
          url: null,
          content: 'Kast habló del crecimiento económico en un seminario.',
        },
      ],
      async (messages) => {
        const system = messages[0]?.content ?? '';
        if (system.includes('factchecable')) {
          return '{"checkable": true, "kinds": ["statement"], "pastSpeech": true}';
        }
        return JSON.stringify({
          label: 'unverifiable',
          confidence: 0.2,
          rationale: 'Ningún fragmento niega que siempre haya dicho eso.',
          evidenceSourceIds: [],
        });
      },
    );
    assert.equal(result.checkable, true);
    if (!result.checkable) return;
    assert.equal(result.label, 'unverifiable');
    assert.match(result.rationale, /niega/);
  });

  it('marks “siempre” false only when a source contradicts it directly', async () => {
    let guidance = '';
    const result = await factcheckSpokenSentence(
      'Yo siempre he dicho que en Chile solo se iza una bandera.',
      async () => [
        {
          ...hit,
          sourceId: 'decl-bandera',
          kind: 'statement',
          title: 'Declaración sobre la bandera mapuche',
          url: null,
          content: 'Kast dijo que también corresponde izar la bandera mapuche.',
        },
      ],
      async (messages) => {
        const system = messages[0]?.content ?? '';
        if (system.includes('factchecable')) {
          return '{"checkable": true, "kinds": ["statement"], "pastSpeech": true}';
        }
        guidance = system;
        return JSON.stringify({
          label: 'false',
          confidence: 0.9,
          rationale: 'Hay una declaración en la que pide izar también la bandera mapuche.',
          evidenceSourceIds: ['S1'],
        });
      },
    );
    assert.match(guidance, /niegue directo/);
    assert.equal(result.checkable, true);
    if (!result.checkable) return;
    assert.equal(result.label, 'false');
    assert.deepEqual(result.sources.map((source) => source.kind), ['statement']);
  });

  it('drops the sentence just spoken and judges the denial against an earlier post', async () => {
    const sentence = 'No, si yo nunca he dicho que hay una historia gay.';
    let evidence = '';
    const result = await factcheckSpokenSentence(
      sentence,
      async () => [
        {
          ...hit,
          sourceId: 'decl-hoy',
          kind: 'statement',
          title: 'Declaración de hoy',
          url: null,
          content: sentence,
        },
        {
          ...hit,
          sourceId: 'x-865025655750225920',
          kind: 'social_post',
          title: 'José Antonio Kast Rist · La Moneda y la dictadura gay',
          url: 'https://x.com/joseantoniokast/status/865025655750225920',
          content: 'Kast publicó: La Moneda se rinde a la dictadura gay.',
        },
      ],
      async (messages) => {
        const system = messages[0]?.content ?? '';
        if (system.includes('factchecable')) {
          return '{"checkable": true, "kinds": ["statement", "social_post"], "pastSpeech": true}';
        }
        evidence = messages[1]?.content ?? '';
        assert.match(system, /mismo sentido/);
        assert.match(system, /niegue directo/);
        return JSON.stringify({
          label: 'false',
          confidence: 0.91,
          rationale: 'En 2017 publicó que La Moneda se rinde a la dictadura gay, así que negar ese dicho es falso.',
          evidenceSourceIds: ['S1'],
        });
      },
    );
    const payload = JSON.parse(evidence) as { evidence: Array<{ content: string }> };
    assert.equal(payload.evidence.some((item) => item.content === sentence), false);
    assert.match(payload.evidence.map((item) => item.content).join(' '), /dictadura gay/);
    assert.equal(result.checkable, true);
    if (!result.checkable) return;
    assert.equal(result.label, 'false');
    assert.deepEqual(result.sources.map((source) => source.kind), ['social_post']);
  });
});

describe('POST /sentences/factcheck', () => {
  it('returns the verdict from the injected checker', async () => {
    const app = await buildApp(env, {
      factcheckSpokenSentence: async () => ({
        checkable: true,
        kinds: ['law', 'statement'],
        score: 70,
        label: 'mostly_true',
        rationale: 'La ley y la declaración coinciden en lo central.',
        sources: [{ title: 'Ley 21.561 — artículo 1', url: null, kind: 'law' }],
      }),
    });
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/sentences/factcheck',
        payload: { text: 'La jornada será de 40 horas.', personId: '22222222-2222-2222-2222-222222222222' },
      });
      assert.equal(res.statusCode, 200);
      assert.equal(res.json().score, 70);
      assert.deepEqual(res.json().kinds, ['law', 'statement']);
    } finally {
      await app.close();
    }
  });

  it('rejects an empty sentence', async () => {
    const app = await buildApp(env, {
      factcheckSpokenSentence: async () => {
        throw new Error('should not run');
      },
    });
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/sentences/factcheck',
        payload: { text: '   ' },
      });
      assert.equal(res.statusCode, 400);
    } finally {
      await app.close();
    }
  });
});
