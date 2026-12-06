import { readFile } from 'node:fs/promises';
import { curatedXPostSchema, xPostUrl } from '@veria/shared';
import { and, desc, eq, sql } from 'drizzle-orm';
import { createDb, type Db } from './client.js';
import { CHILE_NEWS_KB_ID, storeChileSource } from './news.js';
import { sourceChunks, sources } from './schema.js';
import type { StatementHit } from './statements.js';
import { getMockXTimeline } from './x-demo.js';

export async function findPersonPosts(
  db: Db,
  args: { query: string; personId: string; limit: number },
): Promise<StatementHit[]> {
  const words = [...new Set(args.query.toLowerCase().match(/[\p{L}\p{N}]+/gu))].slice(0, 24);
  if (!words.length) return [];
  const document = sql`to_tsvector('spanish', ${sourceChunks.content} || ' ' || ${sources.title})`;
  const terms = sql`to_tsquery('spanish', ${words.join(' | ')})`;
  return db
    .select({
      sourceId: sources.id,
      chunkId: sourceChunks.id,
      title: sources.title,
      kind: sources.kind,
      authorityTier: sources.authorityTier,
      url: sources.url,
      references: sql<unknown>`${sources.metadata}->'figures'`,
      publishedAt: sources.publishedAt,
      content: sourceChunks.content,
      score: sql<number>`ts_rank(${document}, (${terms}))`,
    })
    .from(sourceChunks)
    .innerJoin(sources, eq(sourceChunks.sourceId, sources.id))
    .where(
      and(
        eq(sources.kbId, CHILE_NEWS_KB_ID),
        eq(sources.kind, 'social_post'),
        sql`${sources.metadata}->>'personId' = ${args.personId}`,
        sql`${document} @@ (${terms})`,
      ),
    )
    .orderBy(desc(sql`ts_rank(${document}, (${terms}))`), sourceChunks.id)
    .limit(args.limit);
}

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
