import assert from 'node:assert/strict';
import test from 'node:test';
import { readAffiliations, readVote, discoverChamberBills } from './bills.mjs';
import { readSenateVote, senateVoteLinks } from './bills-senate.mjs';
import { citedBillNews, discoverBillNews, mergeBillNews } from './bill-news.mjs';

const affiliationXml = `<DiputadosPeriodoColeccion><DiputadoPeriodo><Diputado><Id>23</Id><Militancias>
  <Militancia><FechaInicio>2025-01-01</FechaInicio><FechaTermino>2026-01-10</FechaTermino><Partido><Id>A</Id><Nombre>Partido A</Nombre></Partido></Militancia>
  <Militancia><FechaInicio>2026-01-12</FechaInicio><Partido><Id>B</Id><Nombre>Partido B</Nombre></Partido></Militancia>
</Militancias></Diputado></DiputadoPeriodo></DiputadosPeriodoColeccion>`;

const member = (id, option) =>
  `<Voto><Diputado><Id>${id}</Id><Nombre>Persona</Nombre></Diputado><OpcionVoto>${option}</OpcionVoto></Voto>`;
const voteXml = (date, votes) =>
  `<Votacion><Id>12</Id><Fecha>${date}</Fecha><Resultado>Aprobado</Resultado><TotalSi>1</TotalSi><TotalNo>0</TotalNo><TotalAbstencion>0</TotalAbstencion><TotalDispensado>0</TotalDispensado><Votos>${votes}</Votos></Votacion>`;

test('fecha la militancia y conserva No Vota separado de una abstención', () => {
  const affiliates = readAffiliations(affiliationXml);
  for (const [date, expected] of [
    ['2026-01-09', 'A'],
    ['2026-01-11', undefined],
    ['2026-01-12', 'B'],
  ]) {
    const key = { Id: '12', Fecha: date, TipoVotacionProyectoLey: 'General' };
    const data = readVote(
      voteXml(date, member(23, 'Afirmativo') + member(24, 'No Vota')),
      key,
      new Map(),
      affiliates,
    );
    assert.equal(data.ballots[0].partyCode, expected);
    assert.equal(data.ballots[1].option, 'No votó');
    assert.equal(data.totals.abstentions, 0);
    assert.match(data.url, /prmIdVotacion=12$/);
  }
});

test('rechaza los detalles que no coinciden con el total o la votación oficial', () => {
  const date = '2026-01-09';
  const xml = voteXml(date, member(23, 'Abstención'));
  assert.throws(() => readVote(xml, { Id: '12', Fecha: date }, new Map(), new Map()), /incompleto/);
  assert.throws(
    () => readVote(xml, { Id: '13', Fecha: date }, new Map(), new Map()),
    /no coincide/,
  );
  assert.throws(() => readAffiliations('<!DOCTYPE x><DiputadosPeriodoColeccion/>'), /inválido/);
});

test('descubre boletines de votos legislativos y de ingresos recientes, incluso al cambiar el año', async () => {
  const fetchXml = async (url) => {
    const method = new URL(url).pathname.split('/').at(-1);
    const year = new URL(url).searchParams.get('prmAnno');
    if (method === 'retornarVotacionesXAnno')
      return `<VotacionesColeccion>
      <Votacion><Descripcion>Boletín N° 18189-14</Descripcion><Fecha>${year}-12-20</Fecha></Votacion>
      <Votacion><Descripcion>Proyecto de Resolución N° 7</Descripcion><Fecha>${year}-12-20</Fecha></Votacion>
    </VotacionesColeccion>`;
    return `<ProyectosLeyColeccion><ProyectoLey><NumeroBoletin>18912-07</NumeroBoletin><FechaIngreso>${year}-01-01</FechaIngreso></ProyectoLey></ProyectosLeyColeccion>`;
  };
  assert.deepEqual(await discoverChamberBills(fetchXml, '2027-01-02'), ['18912-07', '18189-14']);
});

test('acepta noticias con un boletín explícito y deduplica la publicación por URL', () => {
  const data = {
    title: 'Proyecto de ley',
    url: 'https://example.org/noticia',
    content: 'La Cámara discutió el boletín 18.189-14 en la sesión de hoy.',
  };
  assert.equal(citedBillNews('18189-15', data), null);
  const item = citedBillNews('18189-14', data);
  assert(item);
  assert.deepEqual(mergeBillNews([item], [item]), [item]);
  assert.equal(citedBillNews('18189-14', { ...data, url: 'javascript:alert(1)' }), null);
});

test('lee el voto nominal del Senado y verifica el boletín y el conteo', () => {
  const base = 'https://fichapublica.cl';
  const index =
    '<a href="/votaciones/12"><span>Cámara · 24-11-2026</span></a>' +
    '<a href="/votaciones/13"><span>Senado · 24-11-2026</span></a>';
  const [url] = senateVoteLinks(index);
  assert.equal(url, base + '/votaciones/13');
  const html =
    '<header>Votación en sala · Senado · 24-11-2026 ' +
    '<a href="/proyectos/18189-14">Proyecto</a><dl><dt>Qué se votó</dt><dd>En votación, en general, el proyecto.</dd></dl></header>' +
    '<table><caption>Votos por opción</caption><tbody><tr><th>Pareo</th><td>1</td></tr></tbody></table>' +
    '<h3>Pareo <span>(1)</span></h3><ul><li><a href="/persona/alguien">Alguien</a><span>Partido A</span></li></ul>';
  const vote = readSenateVote(html, url, '18189-14', new Map(), new Map([['partido a', 'A']]));
  assert.equal(vote.ballots[0].option, 'Pareo');
  assert.equal(vote.totals.abstentions, 0);
  assert.equal(vote.ballots[0].partyCode, 'A');
  assert.throws(() => readSenateVote(html, url, '18190-14', new Map(), new Map()), /no coincide/);
});

test('la búsqueda de noticias confirma el vínculo en el contenido de la página', async () => {
  const responses = [
    {
      data: {
        news: [
          { url: 'https://example.org/proyecto', title: 'Proyecto habitacional' },
          { url: 'https://example.org/otra', title: 'Otra noticia' },
        ],
      },
    },
    {
      data: {
        markdown: 'El proyecto de regularización corresponde al boletín 18189-14.',
        metadata: { publishedTime: '2026-12-02T00:00:00Z' },
      },
    },
    { data: { markdown: 'Se discutieron los lineamientos de un proyecto distinto.' } },
  ];
  const requests = [];
  const hits = await discoverBillNews('18189-14', 'fake-key', async (url, options) => {
    requests.push({ url, body: JSON.parse(options.body) });
    return Response.json(responses.shift());
  });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].date, '2026-12-02');
  assert.equal(requests[0].body.limit, 2);
  assert(requests[0].body.query.includes('18189-14'));
});
