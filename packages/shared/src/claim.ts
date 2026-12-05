import { z } from 'zod';

export const claimSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  speakerId: z.string().uuid().optional(),
  utteredAt: z.string().datetime().optional(),
  context: z.string().optional(),
  sourceIds: z.array(z.string()).default([]),
});

export type Claim = z.infer<typeof claimSchema>;
