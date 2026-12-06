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

test('el catálogo oficial declara leyes con referencia y un fragmento de evidencia', async () => {
  const catalog = JSON.parse(
    await readFile(new URL('../../data/processed/sources-oficiales-cl.json', import.meta.url), 'utf8'),
  );
  const manifest = JSON.parse(
    await readFile(new URL('../../data/kbs/noticias-cl.json', import.meta.url), 'utf8'),
  );
  const { sourceSchemas } = await import('../../packages/shared/dist/index.js');
  const laws = sourceSchemas.law.array().min(1).parse(catalog);
  assert.equal(new Set(laws.map((law) => law.id)).size, laws.length);
  for (const law of laws) {
    assert.ok(manifest.kinds.includes(law.kind));
    assert.equal(law.jurisdiction, 'CL');
    assert.equal(new URL(law.url).protocol, 'https:');
    assert.ok(law.metadata?.locator);
    assert.ok(law.body.trim());
  }
});
