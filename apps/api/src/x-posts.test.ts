import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { getMockXTimeline, readCuratedXPosts } from '@veria/db';
import { curatedXPostSchema, xPostUrl } from '@veria/shared';
import { buildApp } from './app.js';
import { loadEnv } from './env.js';

test('every curated post belongs to its named roster member and has a distinct X URL', async () => {
  const raw = await readFile(
    new URL('../../../data/processed/cl-persons.json', import.meta.url),
    'utf8',
  );
  const roster: { id: string; nombre: string }[] = JSON.parse(raw);
  const names = new Map(roster.map(({ id, nombre }) => [id, nombre]));
  const posts = await readCuratedXPosts();
  assert.equal(new Set(posts.map((post) => post.postId)).size, posts.length);
  assert.equal(new Set(posts.map((post) => post.personId)).size, 5);
  for (const post of posts) {
    assert.equal(names.get(post.personId), post.authorName);
    assert.equal(new URL(xPostUrl(post)).hostname, 'x.com');
  }
});

test('the profile endpoint lists only the requested politician’s posts without Postgres', async () => {
  const app = await buildApp(loadEnv({ NODE_ENV: 'test', VERIA_DATA_SOURCE: 'files' }));
  try {
    const personId = '92815eed-c1c2-5cbe-93d7-350a85f99018';
    const response = await app.inject({ url: `/politicos/${personId}/publicaciones` });
    assert.equal(response.statusCode, 200);
    const posts = curatedXPostSchema.array().min(1).parse(response.json());
    assert.ok(
      posts.every((post) => post.personId === personId && post.handle === 'JoseMezaPereira'),
    );
    assert.equal((await app.inject({ url: '/politicos/invalid/publicaciones' })).statusCode, 400);
  } finally {
    await app.close();
  }
});

test('the simulated timeline returns the selected account’s posts in reverse order and supports since_id', async () => {
  const posts = await readCuratedXPosts();
  const personId = '960779a1-13da-599f-9f88-c46bdfb5dce1';
  const timeline = getMockXTimeline(posts, personId);
  const ids = ['1904309986387210299', '1904309749769711964', '865025655750225920'];
  assert.deepEqual(
    timeline.data.map(({ id }) => id),
    ids,
  );
  assert.equal(timeline.meta.result_count, 3);
  assert.equal(timeline.data[0]?.text, posts.find((post) => post.postId === ids[0])?.summary);
  assert.deepEqual(
    getMockXTimeline(posts, personId, ids[1]).data.map(({ id }) => id),
    [ids[0]],
  );
  assert.deepEqual(getMockXTimeline(posts, personId, ids[0]), {
    data: [],
    meta: { result_count: 0 },
  });
});
