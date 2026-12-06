import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  extractEvidenceFromPage,
  factualWebQuery,
  planWebInvestigation,
  searchOfficialEvidence,
  type WebInvestigationPlan,
} from './firecrawl.js';

const fixedPlan: WebInvestigationPlan = {
  objective: 'Comprobar el hecho investigado',
  query: 'Persona de Prueba renunciar',
};

const passthroughExtract = async ({
  objective,
  markdown,
}: {
  objective: string;
  markdown: string;
}) => {
  assert.match(objective, /Comprobar|hecho|investig/i);
  return markdown.replace(/\s+/g, ' ').trim().slice(0, 400) || null;
};

test('extracts at most two public pages after LLM plan + scrape + LLM extract', async () => {
  const calls: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body));
    if (url.endsWith('/search')) {
      assert.equal(body.query, fixedPlan.query);
      assert.equal(body.includeDomains, undefined);
      return Response.json({
        success: true,
        data: {
          web: [
            { url: 'http://inseguro.example/http' },
            { url: 'https://www.camara.cl/sesiones/2?utm_source=feed' },
            { url: 'https://www.camara.cl/sesiones/2' },
            { url: 'https://www.latercera.com/politica/kast-renuncia/' },
            { url: 'https://www.gob.cl/presidencia/' },
          ],
        },
      });
    }
    calls.push(body.url);
    return Response.json({
      success: true,
      data: {
        markdown:
          'En el registro oficial de la sesión, Persona de Prueba explicó su decisión de renunciar al cargo al finalizar el mes.',
        metadata: {
          title: 'Registro oficial de la sesión',
          url: body.url.includes('latercera.com')
            ? 'http://publicidad.example.com/redireccion'
            : body.url,
          publishedTime: '2025-06-10',
        },
      },
    });
  };
  const claim = {
    sentence: 'Yo nunca he dicho que iba a renunciar.',
    speakerName: 'Persona de Prueba',
    pastSpeech: true,
  };
  const sources = await searchOfficialEvidence(
    'test-key',
    claim,
    fetcher,
    passthroughExtract,
    async () => fixedPlan,
  );
  assert.deepEqual(calls, [
    'https://www.camara.cl/sesiones/2',
    'https://www.latercera.com/politica/kast-renuncia/',
  ]);
  assert.equal(sources.length, 1);
  assert.equal(sources[0]?.kind, 'chamber_session');
  assert.equal(sources[0]?.publishedAt?.toISOString(), '2025-06-10T00:00:00.000Z');
  assert.match(sources[0]?.content ?? '', /explicó su decisión/);
});

test('indexes BCN LeyChile pages as law using objective-guided extract', async () => {
  const plan: WebInvestigationPlan = {
    objective: 'Comprobar si la jornada laboral baja a 40 horas al quinto año',
    query: 'jornada laboral 40 horas ley Chile',
  };
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body));
    if (url.endsWith('/search')) {
      assert.equal(body.query, plan.query);
      return Response.json({
        success: true,
        data: {
          web: [
            {
              url: 'https://www.bcn.cl/leychile/navegar?idNorma=1191554&utm_source=feed',
              title: 'Ley 21.561',
            },
          ],
        },
      });
    }
    return Response.json({
      success: true,
      data: {
        markdown:
          'Biblioteca del Congreso Nacional.\n\nArtículo primero transitorio. La reducción de la jornada se aplica de forma gradual hasta llegar a 40 horas.',
        metadata: {
          title: 'Ley 21.561 — jornada laboral',
          sourceURL: 'https://www.bcn.cl/leychile/navegar?idNorma=1191554',
          url: 'https://www.bcn.cl/leychile/navegar?idNorma=1191554',
        },
      },
    });
  };
  const sources = await searchOfficialEvidence(
    'test-key',
    { sentence: 'La jornada laboral baja a 40 horas al quinto año.', pastSpeech: false },
    fetcher,
    async ({ objective, markdown }) => {
      assert.match(objective, /40 horas/);
      assert.match(markdown, /40 horas/);
      return 'La reducción de la jornada llega a 40 horas al quinto año.';
    },
    async () => plan,
  );
  assert.equal(sources[0]?.kind, 'law');
  assert.equal(sources[0]?.authorityTier, 5);
  assert.match(sources[0]?.content ?? '', /40 horas/);
});

test('scrapes open web and keeps only LLM excerpts relevant to the objective', async () => {
  const plan: WebInvestigationPlan = {
    objective: 'Comprobar si José Antonio Kast está o estuvo casado',
    query: 'José Antonio Kast cónyuge casado',
  };
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body));
    if (url.endsWith('/search')) {
      assert.equal(body.query, plan.query);
      return Response.json({
        success: true,
        data: { web: [{ url: 'https://es.wikipedia.org/wiki/Jose_Antonio_Kast' }] },
      });
    }
    return Response.json({
      success: true,
      data: {
        markdown: [
          'José Antonio Kast Rist es un abogado y político chileno.',
          '| Cónyuge | María Pía Adriasola Barroilhet (matr. 1991) |',
          'En abril de 1991 se casó con la abogada María Pía Adriasola.',
        ].join('\n'),
        metadata: {
          title: 'José Antonio Kast',
          url: body.url,
        },
      },
    });
  };
  const sources = await searchOfficialEvidence(
    'test-key',
    {
      sentence: 'Yo nunca me he casado en esta vida.',
      speakerName: 'José Antonio Kast',
      pastSpeech: false,
    },
    fetcher,
    async ({ objective, markdown }) => {
      assert.match(objective, /casado/);
      assert.match(markdown, /Cónyuge/);
      return 'Cónyuge: María Pía Adriasola Barroilhet (matr. 1991). Se casó en abril de 1991.';
    },
    async () => plan,
  );
  assert.equal(sources[0]?.kind, 'news');
  assert.match(sources[0]?.content ?? '', /Cónyuge|Adriasola|1991/);
});

test('drops scraped pages when the LLM says they are not relevant to the objective', async () => {
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith('/search')) {
      return Response.json({
        success: true,
        data: { web: [{ url: 'https://www.emol.com/irrelevante/' }] },
      });
    }
    return Response.json({
      success: true,
      data: {
        markdown: 'Nota sobre el clima en Santiago sin datos biográficos.',
        metadata: { title: 'Clima', url: String(JSON.parse(String(init?.body)).url) },
      },
    });
  };
  const sources = await searchOfficialEvidence(
    'test-key',
    { sentence: 'Yo nunca me he casado.', speakerName: 'José Antonio Kast', pastSpeech: false },
    fetcher,
    async () => null,
    async () => ({ objective: 'Comprobar si está casado', query: 'Kast casado' }),
  );
  assert.deepEqual(sources, []);
});

test('planWebInvestigation asks the LLM for objective + query', async () => {
  const plan = await planWebInvestigation(
    {
      sentence: 'Yo nunca me he casado en esta vida.',
      speakerName: 'José Antonio Kast Rist',
      pastSpeech: false,
    },
    async (messages) => {
      assert.match(messages[0]?.content ?? '', /objetivo|objective|fact-checking/i);
      const payload = JSON.parse(messages[1]!.content);
      assert.equal(payload.speakerName, 'José Antonio Kast Rist');
      return JSON.stringify({
        objective: 'Comprobar si José Antonio Kast Rist está o estuvo casado',
        query: 'José Antonio Kast Rist cónyuge casado',
      });
    },
  );
  assert.match(plan.objective, /casado/);
  assert.match(plan.query, /Kast/);
});

test('extractEvidenceFromPage analyzes the scraped page against the objective', async () => {
  const excerpt = await extractEvidenceFromPage(
    {
      objective: 'Comprobar si José Antonio Kast está casado',
      claimText: 'José Antonio Kast — Yo nunca me he casado en esta vida.',
      pageTitle: 'José Antonio Kast',
      markdown: `
| Cónyuge | María Pía Adriasola Barroilhet (matr. 1991) |
En abril de 1991 se casó con María Pía Adriasola.
`,
    },
    async (messages) => {
      assert.match(messages[0]?.content ?? '', /objetivo|evidencia/i);
      const payload = JSON.parse(messages[1]!.content) as { objective: string; page: string };
      assert.match(payload.objective, /casado/);
      assert.match(payload.page, /Cónyuge/);
      return JSON.stringify({
        relevant: true,
        excerpt: 'Cónyuge: María Pía Adriasola Barroilhet (matr. 1991).',
      });
    },
  );
  assert.match(excerpt ?? '', /Adriasola/);
});

test('factualWebQuery remains as planner fallback', () => {
  assert.equal(
    factualWebQuery({
      sentence: 'Yo nunca me he casado en esta vida.',
      speakerName: 'José Antonio Kast Rist',
      pastSpeech: false,
    }),
    'José Antonio Kast Rist casado',
  );
});
