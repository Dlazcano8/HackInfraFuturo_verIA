import { z } from 'zod';

export const SOURCE_KINDS = [
  'law',
  'ministry_doc',
  'serve_record',
  'chamber_session',
  'news',
  'poll',
  'wiki',
  'social_post',
  'statement',
] as const;

export type SourceKind = (typeof SOURCE_KINDS)[number];

export const sourceKindSchema = z.enum(SOURCE_KINDS);

export const sourceBaseSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  body: z.string(),
  url: z.string().url().optional(),
  publishedAt: z.string().datetime().optional(),
  authorityTier: z.number().int().min(1).max(5),
  metadata: z.record(z.unknown()).optional(),
});

export type SourceBase = z.infer<typeof sourceBaseSchema>;

const lawSchema = sourceBaseSchema.extend({
  kind: z.literal('law'),
  number: z.string().optional(),
  jurisdiction: z.string().optional(),
});

const ministryDocSchema = sourceBaseSchema.extend({
  kind: z.literal('ministry_doc'),
  ministry: z.string().min(1),
});

const serveRecordSchema = sourceBaseSchema.extend({
  kind: z.literal('serve_record'),
  personId: z.string().uuid().optional(),
  role: z.string().optional(),
});

const chamberSessionSchema = sourceBaseSchema.extend({
  kind: z.literal('chamber_session'),
  chamber: z.string().min(1),
  sessionDate: z.string().min(1),
});

const newsSchema = sourceBaseSchema.extend({
  kind: z.literal('news'),
  outlet: z.string().min(1),
});

const pollSchema = sourceBaseSchema.extend({
  kind: z.literal('poll'),
  pollster: z.string().min(1),
  sampleSize: z.number().int().positive().optional(),
});

const wikiSchema = sourceBaseSchema.extend({
  kind: z.literal('wiki'),
  pageTitle: z.string().min(1),
});

const socialPostSchema = sourceBaseSchema.extend({
  kind: z.literal('social_post'),
});

const statementSchema = sourceBaseSchema.extend({
  kind: z.literal('statement'),
  personId: z.string().uuid(),
  speaker: z.string().min(1),
  role: z.string().optional(),
});

export const sourceSchemas = {
  law: lawSchema,
  ministry_doc: ministryDocSchema,
  serve_record: serveRecordSchema,
  chamber_session: chamberSessionSchema,
  news: newsSchema,
  poll: pollSchema,
  wiki: wikiSchema,
  social_post: socialPostSchema,
  statement: statementSchema,
} as const;

export type SourceMap = {
  law: z.infer<typeof lawSchema>;
  ministry_doc: z.infer<typeof ministryDocSchema>;
  serve_record: z.infer<typeof serveRecordSchema>;
  chamber_session: z.infer<typeof chamberSessionSchema>;
  news: z.infer<typeof newsSchema>;
  poll: z.infer<typeof pollSchema>;
  wiki: z.infer<typeof wikiSchema>;
  social_post: z.infer<typeof socialPostSchema>;
  statement: z.infer<typeof statementSchema>;
};

export type Source = SourceMap[SourceKind];

export const sourceSchema = z.discriminatedUnion('kind', [
  lawSchema,
  ministryDocSchema,
  serveRecordSchema,
  chamberSessionSchema,
  newsSchema,
  pollSchema,
  wikiSchema,
  socialPostSchema,
  statementSchema,
]);
