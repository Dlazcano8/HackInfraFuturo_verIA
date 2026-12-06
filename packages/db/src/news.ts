import type { SourceKind } from '@veria/shared';
import { and, desc, eq, inArray, ne, notInArray, or, sql } from 'drizzle-orm';
import type { Db } from './client.js';
import { constitutionSourceIds } from './constitution-locators.js';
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

function linkedNewsPeople(personIds: readonly string[]) {
  return or(
    ...personIds.map(
      (id) => sql`${sources.metadata}->'personIds' @> ${JSON.stringify([id])}::jsonb`,
    ),
  );
}

export async function linkNewsPeople(db: Db, sourceId: string, personIds: string[]) {
  if (!personIds.length) return;
  const incoming = JSON.stringify(personIds);
  const existing = sql`coalesce(${sources.metadata}->'personIds', '[]'::jsonb)`;
  await db
    .update(sources)
    .set({
      metadata: sql`jsonb_set(coalesce(${sources.metadata}, '{}'::jsonb), '{personIds}', (
      SELECT jsonb_agg(DISTINCT person_id ORDER BY person_id)
      FROM jsonb_array_elements_text(${existing} || ${incoming}::jsonb) AS links(person_id)
    ))`,
    })
    .where(
      and(
        eq(sources.id, sourceId),
        eq(sources.kbId, CHILE_NEWS_KB_ID),
        eq(sources.kind, 'news'),
        sql`NOT (${existing} @> ${incoming}::jsonb)`,
      ),
    );
}

export async function findPersonNews(db: Db, personId: string, limit = 40) {
  return db
    .select({
      id: sources.id,
      title: sources.title,
      url: sources.url,
      publishedAt: sources.publishedAt,
      outlet: sql<string | null>`${sources.metadata}->>'outlet'`,
    })
    .from(sources)
    .where(
      and(
        eq(sources.kbId, CHILE_NEWS_KB_ID),
        eq(sources.kind, 'news'),
        linkedNewsPeople([personId]),
      ),
    )
    .orderBy(sql`${sources.publishedAt} DESC NULLS LAST`, sources.id)
    .limit(limit);
}

export async function storeChileSource(
  db: Db,
  source: Omit<typeof sources.$inferInsert, 'kbId'>,
  excerpts: string[],
  {
    refresh = false,
    kb = { id: CHILE_NEWS_KB_ID, ...chileEvidenceMetadata },
  }: { refresh?: boolean; kb?: typeof kbs.$inferInsert } = {},
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.insert(kbs).values(kb).onConflictDoNothing();
    const insert = tx.insert(sources).values({ ...source, kbId: kb.id });
    const inserted = await (
      refresh
        ? insert.onConflictDoUpdate({
            target: sources.id,
            set: source,
            setWhere: and(
              eq(sources.kbId, kb.id),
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

function evidenceColumns(score: ReturnType<typeof sql<number>>) {
  return {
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
  };
}

export async function recentPersonNewsEvidence(db: Db, personIds: readonly string[], limit = 5) {
  if (!personIds.length) return [];
  return db
    .select(evidenceColumns(sql<number>`1`))
    .from(sources)
    .innerJoin(
      sourceChunks,
      and(eq(sourceChunks.sourceId, sources.id), eq(sourceChunks.id, sql`${sources.id} || '-0'`)),
    )
    .where(
      and(
        eq(sources.kbId, CHILE_NEWS_KB_ID),
        eq(sources.kind, 'news'),
        linkedNewsPeople(personIds),
      ),
    )
    .orderBy(sql`${sources.publishedAt} DESC NULLS LAST`, sources.id)
    .limit(limit);
}

export type EvidenceScope = 'independent' | { socialBy: string };

export async function findEvidence(
  db: Db,
  query: string,
  kbId: string,
  limit: number,
  filter?: {
    kinds?: readonly SourceKind[];
    scope?: EvidenceScope;
    includeFirecrawl?: boolean;
    sourceId?: string;
    personIds?: readonly string[];
  },
) {
  const kindScope = filter?.kinds?.length ? inArray(sources.kind, [...filter.kinds]) : undefined;
  const scope = filter?.scope;
  const scoped =
    scope === 'independent'
      ? ne(sources.kind, 'social_post')
      : scope
        ? and(
            eq(sources.kind, 'social_post'),
            sql`${sources.metadata}->>'personId' = ${scope.socialBy}`,
          )
        : undefined;
  const discovered = filter?.includeFirecrawl
    ? sql`${sources.metadata}->>'ingestedBy' = 'firecrawl'`
    : undefined;
  const personFilter = filter?.personIds
    ? filter.personIds.length
      ? or(
          inArray(sql`${sources.metadata}->>'personId'`, [...filter.personIds]),
          and(eq(sources.kind, 'news'), linkedNewsPeople(filter.personIds)),
        )
      : sql`false`
    : undefined;
  const sourceFilter = and(
    or(kindScope, discovered),
    scoped,
    personFilter,
    filter?.sourceId ? eq(sources.id, filter.sourceId) : undefined,
  );
  const pinnedIds = scope && typeof scope === 'object' ? [] : constitutionSourceIds(query);
  const pinned = pinnedIds.length
    ? await db
        .select(evidenceColumns(sql<number>`1`))
        .from(sourceChunks)
        .innerJoin(sources, eq(sourceChunks.sourceId, sources.id))
        .where(and(eq(sources.kbId, kbId), sourceFilter, inArray(sources.id, pinnedIds)))
    : [];
  const pinnedById = new Map(pinned.map((hit) => [hit.sourceId, hit]));
  const leading = pinnedIds
    .flatMap((id) => {
      const hit = pinnedById.get(id);
      return hit ? [hit] : [];
    })
    .slice(0, limit);
  const words = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu))].slice(0, 24);
  if (!words.length || leading.length >= limit) return leading;
  const terms = sql`to_tsquery('spanish', ${words.join(' | ')})`;
  const document = sql`to_tsvector('spanish', ${sourceChunks.content} || ' ' || ${sources.title})`;
  const score = sql<number>`ts_rank(${document}, (${terms}))`;
  const ranked = await db
    .select(evidenceColumns(score))
    .from(sourceChunks)
    .innerJoin(sources, eq(sourceChunks.sourceId, sources.id))
    .where(
      and(
        eq(sources.kbId, kbId),
        sourceFilter,
        sql`${document} @@ (${terms})`,
        pinnedIds.length ? notInArray(sources.id, pinnedIds) : undefined,
      ),
    )
    .orderBy(desc(score), desc(sources.publishedAt), sourceChunks.id)
    .limit(limit - leading.length);
  return [...leading, ...ranked];
}
