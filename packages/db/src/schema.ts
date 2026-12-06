import { SOURCE_KINDS, VERDICT_LABELS } from '@veria/shared';
import {
  date,
  doublePrecision,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  vector,
} from 'drizzle-orm/pg-core';

export const sourceKindEnum = pgEnum('source_kind', SOURCE_KINDS);

export const verdictLabelEnum = pgEnum('verdict_label', VERDICT_LABELS);

export const kbs = pgTable('kbs', {
  id: text('id').primaryKey(),
  nombre: text('nombre').notNull(),
  descripcion: text('descripcion'),
  fechaCorte: date('fecha_corte'),
});

export const sources = pgTable('sources', {
  id: text('id').primaryKey(),
  kbId: text('kb_id')
    .notNull()
    .references(() => kbs.id, { onDelete: 'cascade' }),
  kind: sourceKindEnum('kind').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  url: text('url'),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  authorityTier: integer('authority_tier').notNull().default(3),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
});

export const sourceChunks = pgTable('source_chunks', {
  id: text('id').primaryKey(),
  sourceId: text('source_id')
    .notNull()
    .references(() => sources.id, { onDelete: 'cascade' }),
  content: text('content').notNull(),
  embedding: vector('embedding', { dimensions: 1024 }),
});

export const persons = pgTable('persons', {
  id: uuid('id').primaryKey().defaultRandom(),
  nombre: text('nombre').notNull(),
  externalIds: jsonb('external_ids').$type<Record<string, string>>().default({}),
});

export const parties = pgTable('parties', {
  id: text('id').primaryKey(),
  nombre: text('nombre').notNull(),
  abbreviation: text('abbreviation'),
  logoUrl: text('logo_url'),
  /** Percepción liberal → conservador. Null en Independiente. Ver `@veria/shared`. */
  programEmphasis: text('program_emphasis'),
});

export const organs = pgTable('organs', {
  id: text('id').primaryKey(),
  nombre: text('nombre').notNull(),
  kind: text('kind'),
});

export const terms = pgTable('terms', {
  id: text('id').primaryKey(),
  personId: uuid('person_id')
    .notNull()
    .references(() => persons.id, { onDelete: 'cascade' }),
  organId: text('organ_id').references(() => organs.id),
  partyId: text('party_id').references(() => parties.id),
  cargo: text('cargo').notNull(),
  startDate: date('start_date'),
  endDate: date('end_date'),
});

export const relations = pgTable('relations', {
  id: text('id').primaryKey(),
  fromId: text('from_id').notNull(),
  toId: text('to_id').notNull(),
  type: text('type').notNull(),
  weight: doublePrecision('weight').default(1),
  method: text('method'),
  sourceId: text('source_id').references(() => sources.id),
});

export const claims = pgTable('claims', {
  id: text('id').primaryKey(),
  text: text('text').notNull(),
  speakerId: uuid('speaker_id').references(() => persons.id),
  utteredAt: timestamp('uttered_at', { withTimezone: true }),
  context: text('context'),
  sourceIds: jsonb('source_ids').$type<string[]>().default([]),
});

export const verdicts = pgTable('verdicts', {
  id: text('id').primaryKey(),
  claimId: text('claim_id')
    .notNull()
    .references(() => claims.id, { onDelete: 'cascade' }),
  label: verdictLabelEnum('label').notNull(),
  confidence: doublePrecision('confidence').notNull(),
  rationale: text('rationale').notNull(),
  evidenceSourceIds: jsonb('evidence_source_ids').$type<string[]>().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
});

/** Mock counter for read/write sanity checks in the hackathon demo. */
export const sanityCounters = pgTable('sanity_counters', {
  id: text('id').primaryKey(),
  value: integer('value').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export type Kb = typeof kbs.$inferSelect;
export type SourceRow = typeof sources.$inferSelect;
export type PersonRow = typeof persons.$inferSelect;
export type ClaimRow = typeof claims.$inferSelect;
export type VerdictRow = typeof verdicts.$inferSelect;
export type SanityCounter = typeof sanityCounters.$inferSelect;
