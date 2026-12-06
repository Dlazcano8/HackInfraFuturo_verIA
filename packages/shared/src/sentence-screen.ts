import { z } from 'zod';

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

export type SentenceCheck = z.infer<typeof sentenceCheckSchema>;
export type SentenceSource = z.infer<typeof sentenceSourceSchema>;
export type SentenceScreen = z.infer<typeof sentenceScreenSchema>;
