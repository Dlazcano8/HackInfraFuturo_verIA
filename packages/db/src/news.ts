import { and, desc, eq, sql } from 'drizzle-orm';
import type { Db } from './client.js';
import { kbs, sourceChunks, sources } from './schema.js';

export const CHILE_NEWS_KB_ID = 'kb-noticias-cl';
export const chileEvidenceMetadata = {
  nombre: 'Evidencia de Chile',
  descripcion: 'Noticias chilenas y fuentes oficiales para verificar afirmaciones.',
};

export async function hasNews(db: Db, id: string): Promise<boolean> {
  const rows = await db.select({ id: sources.id }).from(sources).where(eq(sources.id, id)).limit(1);
  return rows.length > 0;
}

export async function storeNews(
  db: Db,
  source: Omit<typeof sources.$inferInsert, 'kbId' | 'kind'>,
  excerpts: string[],
): Promise<boolean> {
  return storeChileSource(db, { ...source, kind: 'news' }, excerpts);
}

export async function storeChileSource(
  db: Db,
  source: Omit<typeof sources.$inferInsert, 'kbId'>,
  excerpts: string[],
  { refresh = false } = {},
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx
      .insert(kbs)
      .values({
        id: CHILE_NEWS_KB_ID,
        ...chileEvidenceMetadata,
      })
      .onConflictDoNothing();
    const insert = tx.insert(sources).values({ ...source, kbId: CHILE_NEWS_KB_ID });
    const inserted = await (
      refresh
        ? insert.onConflictDoUpdate({
            target: sources.id,
            set: source,
            setWhere: and(
              eq(sources.kbId, CHILE_NEWS_KB_ID),
              sql`(${sources.body} IS DISTINCT FROM excluded.body OR ${sources.metadata} IS DISTINCT FROM excluded.metadata)`,
            ),
          })
        : insert.onConflictDoNothing()
    ).returning({ id: sources.id });
    if (!inserted.length) return false;
    if (refresh) await tx.delete(sourceChunks).where(eq(sourceChunks.sourceId, source.id));
    await tx.insert(sourceChunks).values(
      excerpts.map((content, index) => ({
        id: `${source.id}-${index}`,
        sourceId: source.id,
        content,
      })),
    );
    return true;
  });
}

export async function findEvidence(db: Db, query: string, kbId: string, limit: number) {
  const words = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu))].slice(0, 24);
  if (!words.length) return [];
  const terms = sql`to_tsquery('spanish', ${words.join(' | ')})`;
  const document = sql`to_tsvector('spanish', ${sourceChunks.content} || ' ' || ${sources.title})`;
  const score = sql<number>`ts_rank(${document}, (${terms}))`;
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
      score,
    })
    .from(sourceChunks)
    .innerJoin(sources, eq(sourceChunks.sourceId, sources.id))
    .where(and(eq(sources.kbId, kbId), sql`${document} @@ (${terms})`))
    .orderBy(desc(score), sourceChunks.id)
    .limit(limit);
}
