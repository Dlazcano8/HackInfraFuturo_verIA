import { z } from 'zod';
import { verdictLabelSchema } from './verdict.js';

export const sentenceCheckSchema = z.object({
  checkable: z.boolean(),
});

export const sentenceSourceSchema = z.object({
  source: z.string().trim().min(1).max(240),
});

export const sentenceScreenSchema = z.discriminatedUnion('checkable', [
  z.object({ checkable: z.literal(false) }),
  z.object({
    checkable: z.literal(true),
    source: sentenceSourceSchema.shape.source,
  }),
]);

export const FACTCHECK_KINDS = [
  'law',
  'ministry_doc',
  'chamber_session',
  'serve_record',
  'news',
  'social_post',
  'statement',
] as const;

export const factcheckKindSchema = z.enum(FACTCHECK_KINDS);

export const spokenFactcheckSchema = z.discriminatedUnion('checkable', [
  z.object({ checkable: z.literal(false) }),
  z.object({
    checkable: z.literal(true),
    kinds: z.array(factcheckKindSchema).min(1),
    score: z.number().int().min(0).max(100),
    label: verdictLabelSchema,
    rationale: z.string().min(1),
    webSearch: z.enum(['searched', 'unavailable']).optional(),
    sources: z.array(
      z.object({
        title: z.string().min(1),
        url: z.string().url().nullable(),
        kind: factcheckKindSchema,
      }),
    ),
  }),
]);

export const SPOKEN_FACTCHECK_STREAM = 'application/x-ndjson';
export const spokenFactcheckEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('web_search') }),
  z.object({ type: z.literal('result'), result: spokenFactcheckSchema }),
  z.object({ type: z.literal('error') }),
]);

export type SpokenFactcheckEvent = z.infer<typeof spokenFactcheckEventSchema>;
export type FactcheckKind = (typeof FACTCHECK_KINDS)[number];
export type SentenceCheck = z.infer<typeof sentenceCheckSchema>;
export type SentenceSource = z.infer<typeof sentenceSourceSchema>;
export type SentenceScreen = z.infer<typeof sentenceScreenSchema>;
export type SpokenFactcheck = z.infer<typeof spokenFactcheckSchema>;
