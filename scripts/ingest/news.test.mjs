import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { ingestFeed, parseFeed } from './news.mjs';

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

test('rechaza documentos con DTD y documentos sin canal RSS', () => {
  assert.throws(() => parseFeed('<!DOCTYPE rss><rss><channel/></rss>', feed));
  assert.throws(() => parseFeed('<html/>', feed));
});

test('el catálogo oficial declara fuentes con referencia y un fragmento de evidencia', async () => {
  const catalog = JSON.parse(
    await readFile(new URL('../../data/processed/sources-oficiales-cl.json', import.meta.url), 'utf8'),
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
  assert.equal(constitution.some((document) => document.id === 'cpr-art-19'), false);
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
