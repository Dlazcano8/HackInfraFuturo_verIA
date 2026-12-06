import { billSchema, newsSnapshotSchema, pollEditionSchema, sourceSchema, VERDICT_LABELS, type SourceKind, type VerdictLabel } from '@veria/shared';
import { config as loadDotenv } from 'dotenv';
import { count, eq, sql } from 'drizzle-orm';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { storeBill } from './bills.js';
import { replaceSessionStatements, type SessionStatementDraft } from './statements.js';
import { createDb } from './client.js';
import { indexCongressAttendance } from './attendance.js';
import { storePollEdition } from './polls.js';
import { indexCuratedXPosts } from './x-posts.js';
import { CHILE_NEWS_KB_ID, chileEvidenceMetadata, linkNewsPeople, storeChileSource, storeNews } from './news.js';
import { claims, kbs, organs, parties, persons, sources, terms, verdicts } from './schema.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadDotenv({ path: path.resolve(__dirname, '../../../.env') });

const SOURCE_KINDS = new Set<SourceKind>([
  'law',
  'ministry_doc',
  'serve_record',
  'chamber_session',
  'news',
  'poll',
  'wiki',
  'social_post',
  'statement',
]);

const VERDICT_LABEL_SET = new Set<string>(VERDICT_LABELS);

type KbSeed = {
  id: string;
  nombre: string;
  descripcion?: string;
  fecha_corte?: string;
};

type SourceSeed = {
  id: string;
  kb_id: string;
  kind: SourceKind;
  title: string;
  body: string;
  url?: string;
  published_at?: string;
  authority_tier: number;
  metadata?: Record<string, unknown>;
};

type PersonSeed = {
  id: string;
  nombre: string;
  external_ids?: Record<string, string>;
};

type ClaimSeed = {
  id: string;
  text: string;
  speaker_id?: string;
  uttered_at?: string;
  context?: string;
  source_ids?: string[];
};

type VerdictSeed = {
  id: string;
  claim_id: string;
  label: VerdictLabel;
  confidence: number;
  rationale: string;
  evidence_source_ids?: string[];
  created_at?: string;
};

type PartySeed = {
  id: string;
  nombre: string;
  abbreviation?: string | null;
  logo_url?: string | null;
  program_emphasis?: string | null;
};

type OrganSeed = {
  id: string;
  nombre: string;
  kind?: string | null;
};

type TermSeed = {
  id: string;
  person_id: string;
  organ_id?: string | null;
  party_id?: string | null;
  cargo: string;
  start_date?: string | null;
  end_date?: string | null;
};

async function readJson<T>(filePath: string): Promise<T> {
  const raw = await fs.readFile(filePath, 'utf8');
  return JSON.parse(raw) as T;
}

function resolveProcessedDir(): string {
  return path.resolve(__dirname, '../../../data/processed');
}

export async function seedIfEmpty(databaseUrl: string): Promise<{ seeded: boolean }> {
  const { db, sql } = createDb(databaseUrl);

  try {
    const [{ value: kbCount } = { value: 0 }] = await db.select({ value: count() }).from(kbs);
    if (kbCount > 0) {
      console.log('Database already has data; skipping seed.');
      return { seeded: false };
    }

    const processedDir = resolveProcessedDir();
    const kbRows = await readJson<KbSeed[]>(path.join(processedDir, 'kbs.json'));
    const sourceRows = await readJson<SourceSeed[]>(path.join(processedDir, 'sources.json'));
    const personRows = await readJson<PersonSeed[]>(path.join(processedDir, 'persons.json'));
    const claimRows = await readJson<ClaimSeed[]>(path.join(processedDir, 'claims.json'));
    const verdictRows = await readJson<VerdictSeed[]>(path.join(processedDir, 'verdicts.json'));

    await db.insert(kbs).values(
      kbRows.map((row) => ({
        id: row.id,
        nombre: row.nombre,
        descripcion: row.descripcion ?? null,
        fechaCorte: row.fecha_corte ?? null,
      })),
    );

    await db.insert(persons).values(
      personRows.map((row) => ({
        id: row.id,
        nombre: row.nombre,
        externalIds: row.external_ids ?? {},
      })),
    );

    await db.insert(sources).values(
      sourceRows.map((row) => {
        if (!SOURCE_KINDS.has(row.kind)) {
          throw new Error(`Invalid source kind in seed: ${row.kind}`);
        }
        return {
          id: row.id,
          kbId: row.kb_id,
          kind: row.kind,
          title: row.title,
          body: row.body,
          url: row.url ?? null,
          publishedAt: row.published_at ? new Date(row.published_at) : null,
          authorityTier: row.authority_tier,
          metadata: row.metadata ?? {},
        };
      }),
    );

    await db.insert(claims).values(
      claimRows.map((row) => ({
        id: row.id,
        text: row.text,
        speakerId: row.speaker_id ?? null,
        utteredAt: row.uttered_at ? new Date(row.uttered_at) : null,
        context: row.context ?? null,
        sourceIds: row.source_ids ?? [],
      })),
    );

    await db.insert(verdicts).values(
      verdictRows.map((row) => {
        if (!VERDICT_LABEL_SET.has(row.label)) {
          throw new Error(`Invalid verdict label in seed: ${row.label}`);
        }
        return {
          id: row.id,
          claimId: row.claim_id,
          label: row.label,
          confidence: row.confidence,
          rationale: row.rationale,
          evidenceSourceIds: row.evidence_source_ids ?? [],
          createdAt: row.created_at ? new Date(row.created_at) : new Date(),
        };
      }),
    );

    console.log(
      `Seeded ${kbRows.length} kbs, ${sourceRows.length} sources, ${personRows.length} persons, ${claimRows.length} claims, ${verdictRows.length} verdicts.`,
    );
    return { seeded: true };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** Idempotent load of data/processed/cl-*.json. Runs even when the demo seed was skipped. */
export async function upsertChileRoster(
  databaseUrl: string,
): Promise<{ persons: number; terms: number }> {
  const { db, sql: client } = createDb(databaseUrl);

  try {
    const processedDir = resolveProcessedDir();
    const partyRows = await readJson<PartySeed[]>(path.join(processedDir, 'cl-parties.json'));
    const organRows = await readJson<OrganSeed[]>(path.join(processedDir, 'cl-organs.json'));
    const personRows = await readJson<PersonSeed[]>(path.join(processedDir, 'cl-persons.json'));
    const termRows = await readJson<TermSeed[]>(path.join(processedDir, 'cl-terms.json'));

    if (partyRows.length > 0) {
      await db
        .insert(parties)
        .values(
          partyRows.map((row) => ({
            id: row.id,
            nombre: row.nombre,
            abbreviation: row.abbreviation ?? null,
            logoUrl: row.logo_url ?? null,
            programEmphasis: row.program_emphasis ?? null,
          })),
        )
        .onConflictDoUpdate({
          target: parties.id,
          set: {
            nombre: sql`excluded.nombre`,
            abbreviation: sql`excluded.abbreviation`,
            logoUrl: sql`excluded.logo_url`,
            programEmphasis: sql`excluded.program_emphasis`,
          },
        });
    }

    if (organRows.length > 0) {
      await db
        .insert(organs)
        .values(
          organRows.map((row) => ({
            id: row.id,
            nombre: row.nombre,
            kind: row.kind ?? null,
          })),
        )
        .onConflictDoUpdate({
          target: organs.id,
          set: {
            nombre: sql`excluded.nombre`,
            kind: sql`excluded.kind`,
          },
        });
    }

    if (personRows.length > 0) {
      await db
        .insert(persons)
        .values(
          personRows.map((row) => ({
            id: row.id,
            nombre: row.nombre,
            externalIds: row.external_ids ?? {},
          })),
        )
        .onConflictDoUpdate({
          target: persons.id,
          set: {
            nombre: sql`excluded.nombre`,
            externalIds: sql`excluded.external_ids`,
          },
        });
    }

    if (termRows.length > 0) {
      await db
        .insert(terms)
        .values(
          termRows.map((row) => ({
            id: row.id,
            personId: row.person_id,
            organId: row.organ_id ?? null,
            partyId: row.party_id ?? null,
            cargo: row.cargo,
            startDate: row.start_date ?? null,
            endDate: row.end_date ?? null,
          })),
        )
        .onConflictDoUpdate({
          target: terms.id,
          set: {
            personId: sql`excluded.person_id`,
            organId: sql`excluded.organ_id`,
            partyId: sql`excluded.party_id`,
            cargo: sql`excluded.cargo`,
            startDate: sql`excluded.start_date`,
            endDate: sql`excluded.end_date`,
          },
        });
    }

    console.log(
      `Upserted Chile roster: ${partyRows.length} parties, ${organRows.length} organs, ${personRows.length} persons, ${termRows.length} terms.`,
    );
    return { persons: personRows.length, terms: termRows.length };
  } finally {
    await client.end({ timeout: 5 });
  }
}

export async function ensureMigratedAndSeeded(databaseUrl: string): Promise<void> {
  const { runMigrations } = await import('./migrate.js');
  await runMigrations(databaseUrl);
  await seedIfEmpty(databaseUrl);
  await upsertChileRoster(databaseUrl);
  await seedOfficialSources(databaseUrl);
  await indexCuratedXPosts(databaseUrl);
  await indexCongressAttendance(databaseUrl);
  await seedPolls(databaseUrl);
  await seedBills(databaseUrl);
  await seedNewsSnapshot(databaseUrl);
  await seedSessionStatements(databaseUrl);
}

async function seedNewsSnapshot(databaseUrl: string): Promise<void> {
  const { articles } = newsSnapshotSchema.parse(
    await readJson<unknown>(path.join(resolveProcessedDir(), 'noticias-semana-cl.json')),
  );
  const { db, sql } = createDb(databaseUrl);
  try {
    let inserted = 0;
    for (const { publishedAt, outlet, personIds, excerpts, ...source } of articles) {
      const added = await storeNews(db, {
        ...source,
        publishedAt: new Date(publishedAt),
        body: excerpts.join('\n'),
        metadata: { outlet, personIds },
      }, excerpts);
      if (added) inserted++;
      else if (personIds.length) await linkNewsPeople(db, source.id, personIds);
    }
    console.log(`Noticias de la carga semanal incorporadas: ${inserted}/${articles.length}.`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function seedBills(databaseUrl: string): Promise<void> {
  const bills = billSchema.array().parse(
    await readJson<unknown>(path.join(resolveProcessedDir(), 'proyectos-cl.json')),
  );
  const { db, sql } = createDb(databaseUrl);
  try {
    for (const bill of bills) await storeBill(db, bill);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function seedPolls(databaseUrl: string): Promise<void> {
  const editions = pollEditionSchema.array().parse(
    await readJson<unknown>(path.join(resolveProcessedDir(), 'encuestas-cl.json')),
  );
  const { db, sql } = createDb(databaseUrl);
  try {
    for (const edition of editions) await storePollEdition(db, edition, { reviewed: true });
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function seedOfficialSources(databaseUrl: string): Promise<void> {
  const documents = sourceSchema
    .array()
    .parse(await readJson<unknown>(path.join(resolveProcessedDir(), 'sources-oficiales-cl.json')));
  const { db, sql } = createDb(databaseUrl);
  try {
    let added = 0;
    for (const {
      id,
      kind,
      title,
      body,
      url,
      authorityTier,
      publishedAt,
      metadata,
      ...details
    } of documents) {
      const inserted = await storeChileSource(
        db,
        {
          id,
          kind,
          title,
          body,
          authorityTier,
          ...(url ? { url } : {}),
          publishedAt: publishedAt ? new Date(publishedAt) : null,
          metadata: { ...metadata, ...details },
        },
        [body],
      );
      if (inserted) added++;
    }
    await db.update(kbs).set(chileEvidenceMetadata).where(eq(kbs.id, CHILE_NEWS_KB_ID));
    console.log(`Fuentes oficiales de Chile incorporadas: ${added}.`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('Missing DATABASE_URL. Copy .env.example to .env and set DATABASE_URL.');
    process.exit(1);
  }

  await seedIfEmpty(databaseUrl);
  await upsertChileRoster(databaseUrl);
  await seedOfficialSources(databaseUrl);
  await indexCuratedXPosts(databaseUrl);
  await indexCongressAttendance(databaseUrl);
  await seedPolls(databaseUrl);
  await seedBills(databaseUrl);
  await seedNewsSnapshot(databaseUrl);
  await seedSessionStatements(databaseUrl);
}

async function seedSessionStatements(databaseUrl: string): Promise<void> {
  const file = path.join(resolveProcessedDir(), 'sesiones-declaraciones-cl.json');
  let raw: string;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch {
    console.log('Sin snapshot de intervenciones de sala.');
    return;
  }
  const parsed = JSON.parse(raw) as Array<Omit<SessionStatementDraft, 'publishedAt'> & { publishedAt: string | null }>;
  if (!Array.isArray(parsed) || !parsed.length) {
    console.log('El snapshot de intervenciones de sala está vacío.');
    return;
  }
  const byDocument = new Map<string, SessionStatementDraft[]>();
  for (const row of parsed) {
    const documentId = row.session?.documentId;
    if (!documentId) continue;
    const drafts = byDocument.get(documentId) ?? [];
    drafts.push({ ...row, publishedAt: row.publishedAt ? new Date(row.publishedAt) : null });
    byDocument.set(documentId, drafts);
  }
  const { db, sql } = createDb(databaseUrl);
  try {
    let count = 0;
    for (const [documentId, drafts] of byDocument) {
      await replaceSessionStatements(db, documentId, drafts);
      count += drafts.length;
    }
    console.log(`Intervenciones de sala incorporadas: ${count}.`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main().catch((err: unknown) => {
    console.error('Seed failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
