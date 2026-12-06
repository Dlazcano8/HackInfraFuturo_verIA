import { readFile } from 'node:fs/promises';
import { curatedXPostSchema, xPostUrl } from '@veria/shared';
import { createDb } from './client.js';
import { storeChileSource } from './news.js';
import { getMockXTimeline } from './x-demo.js';

export async function readCuratedXPosts() {
  const path = new URL('../../../data/processed/publicaciones-x-cl.json', import.meta.url);
  return curatedXPostSchema.array().parse(JSON.parse(await readFile(path, 'utf8')));
}

export async function indexCuratedXPosts(databaseUrl: string): Promise<void> {
  const posts = await readCuratedXPosts();
  const postsById = new Map(posts.map((post) => [post.postId, post]));
  if (postsById.size !== posts.length) throw new Error('La muestra de X contiene IDs duplicados.');
  const personIds = new Set(posts.map((post) => post.personId));
  const timeline = [...personIds].flatMap((personId) => getMockXTimeline(posts, personId).data);
  const { db, sql } = createDb(databaseUrl);
  try {
    let updated = 0;
    for (const item of timeline) {
      const post = postsById.get(item.id)!;
      const body = `Resumen de la publicación de ${post.authorName} (@${post.handle}) del ${post.publishedAt}: ${item.text}`;
      const changed = await storeChileSource(
        db,
        {
          id: `x-${post.postId}`,
          kind: 'social_post',
          title: `${post.authorName} · ${post.title}`,
          body,
          url: xPostUrl(post),
          publishedAt: new Date(item.created_at),
          authorityTier: 2,
          metadata: {
            platform: 'x',
            personId: post.personId,
            handle: post.handle,
            postId: post.postId,
            verificationUrl: post.verificationUrl,
            contentType: 'summary',
          },
        },
        [body],
        { refresh: true },
      );
      if (changed) updated++;
    }
    console.log(`X simulado: ${timeline.length} publicaciones de ${personIds.size} cuentas, ${updated} incorporadas o actualizadas.`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}
