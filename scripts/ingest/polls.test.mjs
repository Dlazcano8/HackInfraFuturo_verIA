import assert from 'node:assert/strict';
import { test } from 'node:test';
import { discoverPolls, extractPoll, latestStudy } from './polls.mjs';

const president = {
  id: '960779a1-13da-599f-9f88-c46bdfb5dce1',
  nombre: 'José Antonio Kast Rist',
  external_ids: { pais: 'CL', rol: 'presidente' },
};
const roster = [
  {
    ...president,
    id: 'another',
    nombre: 'José Antonio Kast Adriasola',
    external_ids: { pais: 'CL', rol: 'diputado' },
  },
  president,
];
const article = (body) =>
  `<script type="application/ld+json">{"datePublished":"2026-11-29T12:00:00Z"}</script><p>${body}</p>`;
const cases = [
  [
    'activa',
    '21,4% de los encuestados aprueba la forma en que José Antonio Kast está conduciendo su gobierno, el 66,5% la desaprueba y el 12,1% no sabe.',
    [21.4, 66.5, 12.1],
  ],
  [
    'criteria',
    'La aprobación del Presidente José Antonio Kast sube 3 puntos, llegando a <strong>26%</strong>. La desaprobación baja a 64% (-4 puntos) y un 10% declara no saber.',
    [26, 64, 10],
  ],
  [
    'cadem',
    'Esta semana 28% aprueba y 68% (-1pto) desaprueba la gestión del Presidente Kast, sin cambios. El mes cierra en 69%.',
    [28, 68],
  ],
];

for (const [series, body, percentages] of cases) {
  test(`extrae la aprobación de ${series} y la atribuye al presidente registrado`, () => {
    const edition = extractPoll(series, 'https://example.org/study/', article(body), roster);
    assert.equal(edition.people[0].personId, president.id);
    assert.deepEqual(
      edition.people[0].results[0].values.map(({ percent }) => percent),
      percentages,
    );
    assert.equal(edition.publishedAt, '2026-11-29');
  });
}

test('omite informes sin fechas, personas identificables o cifras coherentes', () => {
  const [, body] = cases[0];
  const page = 'https://example.org/study/';
  assert.equal(extractPoll('activa', page, body, roster), null);
  assert.equal(extractPoll('activa', page, article(body.replace('66,5%', '86,5%')), roster), null);
  assert.equal(
    extractPoll('activa', page, article(body.replace('José Antonio Kast', 'Otra Persona')), roster),
    null,
  );
  assert.equal(
    extractPoll('cep', page, article('Resultados disponibles solo en PDF.'), roster),
    null,
  );
});

test('descubre la última edición oficial y aísla fallos por fuente', async () => {
  const cepUrl = 'https://www.cepchile.cl/encuesta/encuesta-cep-n-98/';
  assert.equal(
    latestStudy(
      'cep',
      '<a href="https://example.org/encuesta/encuesta-cep-n-99/">Externa</a>' +
        '<a href="/encuesta/encuesta-cep-n-98/">Actual</a><a href="/encuesta/encuesta-cep-n-97/">Anterior</a>',
    ),
    cepUrl,
  );

  const results = await discoverPolls({
    roster,
    fetchPage: async (url) => {
      if (url.includes('/opinion-publica/')) return `<a href="${cepUrl}">Nueva edición</a>`;
      if (url === cepUrl) return article('Resultados disponibles solo en PDF.');
      throw new Error('Indisponible');
    },
  });
  assert.equal(results.filter((result) => result.status === 'rejected').length, 3);
  assert.deepEqual(results.at(-1).value, {
    series: 'cep',
    url: cepUrl,
    status: 'requiere revisión',
  });
});
