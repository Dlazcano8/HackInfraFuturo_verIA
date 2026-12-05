import { z } from 'zod';

export const personaSchema = z.object({
  id: z.string().uuid(),
  nombre: z.string().min(1),
  externalIds: z.record(z.string()).default({}),
  party: z.string().optional(),
  bio: z.string().optional(),
});

export type Persona = z.infer<typeof personaSchema>;
