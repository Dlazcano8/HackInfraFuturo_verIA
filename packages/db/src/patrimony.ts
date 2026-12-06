import { patrimonyDeclarationSchema, type PatrimonyDeclaration } from '@veria/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { Db } from './client.js';
import { findEvidence } from './news.js';
import { kbs, sourceChunks, sources } from './schema.js';

export const PATRIMONY_KB_ID = 'kb-patrimonio-cl';
const patrimonySourceId = (personId: string) => `patrimonio-${personId}`;

function declarationChunks(declaration: PatrimonyDeclaration): string[] {
  const header = `Según la última declaración pública de intereses y patrimonio de ${declaration.nombre}, presentada el ${declaration.date}, ${declaration.type} (InfoProbidad, declaración ${declaration.declarationId}). Cargo declarado: ${declaration.declaredOffice ?? declaration.role}.`;
  const { summary } = declaration;
  const chunks = [
    `${header}\nInmuebles: ${summary.properties}. Vehículos: ${summary.vehicles}. Participaciones en sociedades: ${summary.companies}. Pasivo global declarado: ${summary.debt ?? 'sin monto publicado'}.`,
  ];
  for (const { label, items } of declaration.categories) {
    const lines = items.map(({ title, details, amount }) =>
      [title, details, amount && `${amount.label}: ${amount.value}`].filter(Boolean).join(' · '),
    );
    for (let index = 0; index < lines.length; index += 12) {
      chunks.push(`${header}\n${label}\n${lines.slice(index, index + 12).join('\n')}`);
    }
  }
  return chunks;
}

export async function storePatrimonyDeclaration(
  db: Db,
  declaration: PatrimonyDeclaration,
): Promise<boolean> {
  const id = patrimonySourceId(declaration.personId);
  const chunks = declarationChunks(declaration);
  const source = {
    kbId: PATRIMONY_KB_ID,
    kind: 'serve_record' as const,
    title: `Declaración de intereses y patrimonio · ${declaration.nombre}`,
    body: chunks.join('\n\n'),
    url: declaration.officialUrl,
    publishedAt: new Date(`${declaration.date}T00:00:00.000Z`),
    authorityTier: 4,
    metadata: {
      contentType: 'patrimony',
      personId: declaration.personId,
      declarationId: declaration.declarationId,
      declaration,
    },
  };
  return db.transaction(async (tx) => {
    await tx
      .insert(kbs)
      .values({
        id: PATRIMONY_KB_ID,
        nombre: 'Patrimonio e intereses parlamentarios',
        descripcion:
          'Últimas declaraciones públicas de diputados y senadores, con enlace a InfoProbidad.',
      })
      .onConflictDoNothing();
    const updated = await tx
      .insert(sources)
      .values({ id, ...source })
      .onConflictDoUpdate({
        target: sources.id,
        set: source,
        setWhere: and(
          eq(sources.kbId, PATRIMONY_KB_ID),
          sql`(
          ${sources.publishedAt} < excluded.published_at
          OR (${sources.publishedAt} = excluded.published_at
            AND (${sources.metadata}->>'declarationId')::bigint <= (excluded.metadata->>'declarationId')::bigint)
        )`,
          sql`${sources.metadata} IS DISTINCT FROM excluded.metadata`,
        ),
      })
      .returning({ id: sources.id });
    if (!updated.length) return false;
    await tx.delete(sourceChunks).where(eq(sourceChunks.sourceId, id));
    await tx.insert(sourceChunks).values(
      chunks.map((content, index) => ({
        id: `${id}-${index}`,
        sourceId: id,
        content,
      })),
    );
    return true;
  });
}

export async function findPersonPatrimony(
  db: Db,
  personId: string,
): Promise<PatrimonyDeclaration | null> {
  const [source] = await db
    .select({ metadata: sources.metadata })
    .from(sources)
    .where(and(eq(sources.kbId, PATRIMONY_KB_ID), eq(sources.id, patrimonySourceId(personId))))
    .limit(1);
  if (!source) return null;
  return patrimonyDeclarationSchema.parse(source.metadata?.declaration);
}

export function findPatrimonyEvidence(db: Db, query: string, personId: string) {
  return findEvidence(db, query, PATRIMONY_KB_ID, 6, { sourceId: patrimonySourceId(personId) });
}
