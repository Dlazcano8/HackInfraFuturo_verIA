import { z } from 'zod';
import { verdictLabelSchema } from './verdict.js';

export const VERIFICATION_MESSAGE_LIMIT = 2000;
export const verificationChatResponseSchema = z.object({
  reply: z.string().min(1),
  claim: z.string().min(1).nullable(),
  verdict: verdictLabelSchema.nullable(),
  webSearch: z.enum(['searched', 'unavailable']).optional(),
  inference: z
    .object({
      conclusion: z.string().min(1),
      missingEvidence: z.string().min(1),
    })
    .optional(),
  sources: z.array(z.object({ title: z.string().min(1), url: z.string().url().nullable() })),
});

export type VerificationChatResponse = z.infer<typeof verificationChatResponseSchema>;
