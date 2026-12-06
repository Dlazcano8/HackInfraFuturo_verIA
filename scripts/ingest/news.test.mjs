import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { archiveArticles } from './news-archive.mjs';
import { newsPeopleMatcher } from './news-people.mjs';
import { ingestArticles, ingestFeed, parseFeed } from './news.mjs';

const feed = { outlet: 'Medio chileno', url: 'https://medio.cl/feed' };
const xml = `<rss><channel><item>
  <title>Presupuesto de Chile</title>
  <link>https://medio.cl/presupuesto?utm_source=feed&amp;a=1#inicio</link>
  <description><![CDATA[<p>El presupuesto sube en 2027.</p>
    <a href="https://www.hacienda.gob.cl/cifras">Cifras oficiales</a>]]></description>
</item></channel></rss>`;

test('normaliza la URL y conserva los enlaces oficiales del RSS', () => {
  const [item] = parseFeed(xml, feed);
  assert.equal(item.url, 'https://medio.cl/presupuesto?a=1');
  assert.equal(item.body, 'El presupuesto sube en 2027. Cifras oficiales');
  assert.deepEqual(item.metadata.primaryUrls, ['https://www.hacienda.gob.cl/cifras']);
});

test('la segunda ingesta omite artículos guardados', async () => {
  const saved = new Map();
  let calls = 0;
  const excerpts = ['El presupuesto sube en 2027.'];
  const deps = {
    fetchFeed: async () => xml,
    exists: async (id) => saved.has(id),
    processNews: async () => {
      calls++;
      return { topic: 'Presupuesto', claims: [], excerpts };
    },
    save: async (item, chunks) => {
      assert.deepEqual(chunks, excerpts);
      saved.set(item.id, item);
      return true;
    },
  };
  assert.deepEqual(await ingestFeed(feed, deps), { candidates: 1, inserted: 1, failed: 0 });
  assert.deepEqual(await ingestFeed(feed, deps), { candidates: 1, inserted: 0, failed: 0 });
  assert.equal(calls, 1);
});

test('vincula varios políticos sin atribuir un apellido ambiguo', () => {
  const match = newsPeopleMatcher([
    { id: 'presidente', nombre: 'José Antonio Kast Rist', external_ids: { rol: 'presidente' } },
    { id: 'diputado', nombre: 'José Antonio Kast Adriasola', external_ids: { rol: 'diputado' } },
    { id: 'rabat', nombre: 'Fernando José Rabat Celis', external_ids: { rol: 'ministro' } },
    { id: 'del-real', nombre: 'Catalina Del Real Mihovilovic', external_ids: { rol: 'diputado' } },
  ]);
  assert.deepEqual(match({ title: 'José Antonio Kast se reunió con Rabat', body: '' }), []);
  assert.deepEqual(
    match({
      title: 'Presidente Kast habló sobre el ministro Rabat',
      body: 'Catalina Del Real comentó el anuncio.',
    }),
    ['del-real', 'presidente', 'rabat'],
  );
});

test('reingesta agrega vínculos al registro existente sin pedir otro análisis', async () => {
  const [article] = parseFeed(xml, feed);
  const links = [];
  const result = await ingestArticles([article], {
    exists: async () => true,
    matchPeople: () => ['politico-a', 'politico-b'],
    processNews: () => assert.fail('no debe analizar de nuevo'),
    save: () => assert.fail('no debe insertar de nuevo'),
    relink: async (id, ids) => links.push([id, ids]),
  });
  assert.deepEqual(result, { candidates: 1, inserted: 0, failed: 0 });
  assert.deepEqual(links, [[article.id, ['politico-a', 'politico-b']]]);
});

test('Cooperativa usa la fecha de publicación y el cuerpo del artículo', async () => {
  const home = 'https://www.cooperativa.cl';
  const link = `${home}/noticias/pais/politica/noticia/2026-12-01/130000.html`;
  const config = {
    ...feed,
    archive: { kind: 'cooperativa', url: `${home}/noticias/sitemap_pags.xml` },
  };
  const articles = await archiveArticles(config, {
    since: new Date('2026-12-02T11:00Z'),
    until: new Date('2026-12-06T11:00Z'),
    fetchText: async (url) => {
      if (url === config.archive.url)
        return {
          text: `<urlset><url><loc>${link}</loc></url><url><loc>https://otro.cl/noticias/pais/politica/2026-12-02/130000.html</loc></url></urlset>`,
        };
      assert.equal(url, link);
      return {
        text: '<meta property="og:title" content="Votación"><script type="application/ld+json">{"datePublished":"2026-12-02T09:00:00-03:00"}</script><div id="cuerpo-ad"><p>Los diputados votaron la iniciativa.</p></div>',
      };
    },
    onError: (err) => assert.fail(err.message),
  });
  assert.equal(articles.length, 1);
  assert.equal(articles[0].body, 'Los diputados votaron la iniciativa.');
  assert.equal(articles[0].publishedAt.toISOString(), '2026-12-02T12:00:00.000Z');
});

test('CIPER aplica el corte horario a los artículos de su archivo', async () => {
  const config = {
    ...feed,
    archive: { kind: 'wordpress', url: 'https://medio.cl/wp-json/wp/v2/posts' },
  };
  const row = {
    link: 'https://medio.cl/uno',
    title: { rendered: 'Uno' },
    content: { rendered: '<p>Texto del artículo</p>' },
  };
  const articles = await archiveArticles(config, {
    since: new Date('2026-12-01T12:00Z'),
    until: new Date('2026-12-06T12:00Z'),
    fetchText: async (url) => {
      assert.equal(url.searchParams.get('after'), '2026-12-01T00:00:00');
      return {
        headers: new Headers(),
        text: JSON.stringify([
          { ...row, date_gmt: '2026-12-01T11:59:59' },
          { ...row, date_gmt: '2026-12-01T12:00:00' },
        ]),
      };
    },
  });
  assert.equal(articles.length, 1);
});

test('rechaza documentos con DTD y documentos sin canal RSS', () => {
  assert.throws(() => parseFeed('<!DOCTYPE rss><rss><channel/></rss>', feed));
  assert.throws(() => parseFeed('<html/>', feed));
});

test('la carga versionada cubre siete días y enlaza exclusivamente a personas de la nómina', async () => {
  const read = async (file) =>
    JSON.parse(await readFile(new URL(`../../data/processed/${file}`, import.meta.url), 'utf8'));
  const { newsSnapshotSchema } = await import('../../packages/shared/dist/index.js');
  const snapshot = newsSnapshotSchema.parse(await read('noticias-semana-cl.json'));
  const people = new Set((await read('cl-persons.json')).map(({ id }) => id));
  const { from, to, articles } = snapshot;
  assert.equal(Date.parse(to) - Date.parse(from), 7 * 24 * 60 * 60 * 1000);
  assert.equal(new Set(articles.map(({ id }) => id)).size, articles.length);
  assert.ok(articles.some(({ personIds }) => personIds.length >= 2));
  for (const { id, url, personIds, publishedAt } of articles) {
    assert.equal(id, 'news-' + createHash('sha256').update(url).digest('hex'));
    assert.ok(personIds.every((personId) => people.has(personId)));
    assert.ok(publishedAt >= from && publishedAt <= to);
  }
});

test('el catálogo oficial declara fuentes con referencia y un fragmento de evidencia', async () => {
  const catalog = JSON.parse(
    await readFile(
      new URL('../../data/processed/sources-oficiales-cl.json', import.meta.url),
      'utf8',
    ),
  );
  const manifest = JSON.parse(
    await readFile(new URL('../../data/kbs/noticias-cl.json', import.meta.url), 'utf8'),
  );
  const { sourceSchema } = await import('../../packages/shared/dist/index.js');
  const documents = sourceSchema.array().min(1).parse(catalog);
  assert.equal(new Set(documents.map((document) => document.id)).size, documents.length);
  for (const document of documents) {
    assert.ok(manifest.kinds.includes(document.kind));
    if (document.kind === 'law') assert.equal(document.jurisdiction, 'CL');
    assert.equal(new URL(document.url).protocol, 'https:');
    assert.ok(document.metadata?.locator);
    assert.ok(document.body.trim());
  }
  const constitution = documents.filter((document) => document.id.startsWith('cpr-'));
  assert.equal(constitution.length, 250);
  assert.equal(constitution.filter((document) => document.id.startsWith('cpr-art-19-')).length, 26);
  assert.equal(
    constitution.some((document) => document.id === 'cpr-art-19'),
    false,
  );
  for (const document of constitution) {
    assert.equal(document.authorityTier, 5);
    assert.match(document.title, /^Constitución Política de la República de Chile — /);
    assert.match(document.body, /^Dato duro oficial de la Constitución Política/);
    assert.equal(document.metadata.reliability, 'dato_duro');
    assert.equal(document.metadata.contentType, 'official_text');
    assert.equal(document.metadata.instrument, 'Constitución Política de la República de Chile');
  }
  const laws = {
    'ley-21561-': 12,
    'ley-20880-': 61,
    'ley-20285-': 64,
    'ley-18603-': 79,
  };
  for (const [prefix, count] of Object.entries(laws)) {
    const rows = documents.filter((document) => document.id.startsWith(prefix));
    assert.equal(rows.length, count);
    for (const document of rows) {
      assert.equal(document.authorityTier, 5);
      assert.match(document.body, /^Dato duro oficial de la Ley /);
      assert.equal(document.metadata.reliability, 'dato_duro');
      assert.equal(document.metadata.contentType, 'official_text');
    }
  }
});
