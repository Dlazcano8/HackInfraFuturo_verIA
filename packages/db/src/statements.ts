import type { SourceKind } from '@veria/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from './client.js';
import { kbs, sourceChunks, sources } from './schema.js';

export const DECLARATIONS_KB_ID = 'kb-declaraciones';

const declarationsKb = {
  id: DECLARATIONS_KB_ID,
  nombre: 'Declaraciones',
  descripcion: 'Transcripciones guardadas de políticos. Cada guardado es una declaración nueva.',
};

export type DeclarationDraft = {
  id: string;
  personId: string;
  nombre: string;
  cargo: string;
  title: string;
  sentences: string[];
  embeddings: number[][];
  publishedAt: Date;
};

export type StatementHit = {
  sourceId: string;
  chunkId: string;
  title: string;
  kind: SourceKind;
  authorityTier: number;
  url: string | null;
  references: unknown;
  publishedAt: Date | null;
  content: string;
  score: number;
};

const personId = sql`${sources.metadata}->>'personId'`;

function vectorLiteral(values: number[]): string {
  if (values.length !== 1024 || values.some((value) => !Number.isFinite(value))) {
    throw new Error('El embedding de la declaración no tiene 1024 dimensiones.');
  }
  return `[${values.join(',')}]`;
}

export async function saveDeclaration(db: Db, draft: DeclarationDraft): Promise<void> {
  if (!draft.sentences.length) throw new Error('La declaración no tiene oraciones.');
  if (draft.embeddings.length !== draft.sentences.length) {
    throw new Error('Falta el embedding de alguna oración.');
  }
  for (const embedding of draft.embeddings) vectorLiteral(embedding);
  await db.transaction(async (tx) => {
    await tx.insert(kbs).values(declarationsKb).onConflictDoNothing();
    await tx.insert(sources).values({
      id: draft.id,
      kbId: DECLARATIONS_KB_ID,
      kind: 'statement',
      title: draft.title,
      body: draft.sentences.join('\n'),
      publishedAt: draft.publishedAt,
      authorityTier: 2,
      metadata: { personId: draft.personId, nombre: draft.nombre, cargo: draft.cargo },
    });
    await tx.insert(sourceChunks).values(
      draft.sentences.map((content, index) => ({
        id: `${draft.id}-${index}`,
        sourceId: draft.id,
        content,
        embedding: draft.embeddings[index],
      })),
    );
  });
}

function statementScope(personIds: string[]) {
  return and(eq(sources.kbId, DECLARATIONS_KB_ID), inArray(personId, personIds));
}

const statementColumns = {
  sourceId: sources.id,
  chunkId: sourceChunks.id,
  title: sources.title,
  kind: sources.kind,
  authorityTier: sources.authorityTier,
  url: sources.url,
  references: sql<unknown>`${sources.metadata}->'figures'`,
  publishedAt: sources.publishedAt,
  content: sourceChunks.content,
};

export async function recentStatements(db: Db, speakerId: string, limit: number): Promise<StatementHit[]> {
  return db
    .select({ ...statementColumns, score: sql<number>`0` })
    .from(sourceChunks)
    .innerJoin(sources, eq(sourceChunks.sourceId, sources.id))
    .where(statementScope([speakerId]))
    .orderBy(desc(sources.publishedAt), sourceChunks.id)
    .limit(limit);
}

export async function findStatements(
  db: Db,
  args: { query: string; personIds: string[]; embedding?: number[]; limit: number },
): Promise<StatementHit[]> {
  if (!args.personIds.length) return [];
  const words = [...new Set(args.query.toLowerCase().match(/[\p{L}\p{N}]+/gu))].slice(0, 24);
  const scope = statementScope(args.personIds);
  const textHits = words.length
    ? await db
        .select({
          ...statementColumns,
          score: sql<number>`ts_rank(to_tsvector('spanish', ${sourceChunks.content}), to_tsquery('spanish', ${words.join(' | ')}))`,
        })
        .from(sourceChunks)
        .innerJoin(sources, eq(sourceChunks.sourceId, sources.id))
        .where(and(scope, sql`to_tsvector('spanish', ${sourceChunks.content}) @@ to_tsquery('spanish', ${words.join(' | ')})`))
        .orderBy(desc(sql`ts_rank(to_tsvector('spanish', ${sourceChunks.content}), to_tsquery('spanish', ${words.join(' | ')}))`), sourceChunks.id)
        .limit(args.limit)
    : [];
  if (!args.embedding) return textHits;
  try {
    const literal = vectorLiteral(args.embedding);
    const vectorHits = await db
      .select({
        ...statementColumns,
        score: sql<number>`1 - (${sourceChunks.embedding} <=> ${literal}::vector)`,
      })
      .from(sourceChunks)
      .innerJoin(sources, eq(sourceChunks.sourceId, sources.id))
      .where(and(scope, sql`${sourceChunks.embedding} is not null`))
      .orderBy(sql`${sourceChunks.embedding} <=> ${literal}::vector`, sourceChunks.id)
      .limit(args.limit);
    return mergeHits(textHits, vectorHits, args.limit);
  } catch {
    return textHits;
  }
}

export function mergeHits(first: StatementHit[], second: StatementHit[], limit: number): StatementHit[] {
  const seen = new Set<string>();
  const merged: StatementHit[] = [];
  for (const hit of [...first, ...second]) {
    if (seen.has(hit.chunkId)) continue;
    seen.add(hit.chunkId);
    merged.push(hit);
    if (merged.length >= limit) break;
  }
  return merged;
}
