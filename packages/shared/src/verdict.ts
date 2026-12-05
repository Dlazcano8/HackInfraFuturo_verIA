import { z } from 'zod';

export const VERDICT_LABELS = [
  'true',
  'mostly_true',
  'mixture',
  'mostly_false',
  'false',
  'unverifiable',
] as const;

export type VerdictLabel = (typeof VERDICT_LABELS)[number];

export const verdictSchema = z.object({
  id: z.string().min(1),
  claimId: z.string().min(1),
  label: z.enum(VERDICT_LABELS),
  confidence: z.number().min(0).max(1),
  rationale: z.string().min(1),
  evidenceSourceIds: z.array(z.string()).default([]),
  createdAt: z.string().datetime().optional(),
});

export type Verdict = z.infer<typeof verdictSchema>;
