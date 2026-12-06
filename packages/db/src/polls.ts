import { POLL_SERIES, personPollSchema, type PollEdition, type PersonPoll } from '@veria/shared';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { Db } from './client.js';
import { storeChileSource } from './news.js';
import { sources } from './schema.js';

export const POLLS_KB_ID = 'kb-encuestas-cl';

export async function storePollEdition(db: Db, edition: PollEdition, { reviewed = false } = {}) {
  const { people, ...details } = edition;
  let changed = 0;
  for (const person of people) {
    const id = `poll-${edition.series}-${edition.publishedAt}-${person.personId}`;
    const title = `${POLL_SERIES[edition.series]} · ${person.name} · ${edition.publishedAt}`;
    const context = [
      title,
      edition.fieldwork && `Trabajo de campo: ${edition.fieldwork.from} a ${edition.fieldwork.to}.`,
      edition.sampleSize && `Muestra total del estudio: ${edition.sampleSize}.`,
      edition.methodology,
    ]
      .filter(Boolean)
      .join(' ');
    const body =
      `${context}\n` +
      person.results
        .map((result) =>
          [
            `${result.indicator}. Base: ${result.base}.`,
            result.values.map(({ label, percent }) => `${label}: ${percent}%`).join('; ') + '.',
            result.note,
            result.page && `Página ${result.page} del informe.`,
          ]
            .filter(Boolean)
            .join(' '),
        )
        .join('\n');
    const saved = await storeChileSource(
      db,
      {
        id,
        kind: 'poll',
        title,
        body,
        url: edition.reportUrl ?? edition.url,
        publishedAt: new Date(edition.publishedAt),
        authorityTier: 4,
        metadata: { ...details, person, personId: person.personId },
      },
      [body],
      { kb: { id: POLLS_KB_ID, nombre: 'Encuestas de Chile' }, refresh: reviewed },
    );
    if (saved) changed += 1;
  }
  return changed;
}

export async function findPersonPolls(db: Db, personId: string): Promise<PersonPoll[]> {
  const rows = await db
    .select({ metadata: sources.metadata })
    .from(sources)
    .where(and(eq(sources.kbId, POLLS_KB_ID), sql`${sources.metadata}->>'personId' = ${personId}`))
    .orderBy(desc(sources.publishedAt), sources.id)
    .limit(24);
  return rows.map(({ metadata }) => personPollSchema.parse(metadata));
}
