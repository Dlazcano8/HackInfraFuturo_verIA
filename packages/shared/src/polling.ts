import { z } from 'zod';

export const POLL_SERIES = {
  activa: 'Pulso Ciudadano · Activa',
  criteria: 'Agenda Criteria',
  cadem: 'Plaza Pública · Cadem',
  cep: 'Encuesta CEP',
} as const;

const date = z.string().date();
export const pollEditionSchema = z.object({
  series: z.enum(['activa', 'criteria', 'cadem', 'cep']),
  publishedAt: date,
  fieldwork: z.object({ from: date, to: date }).optional(),
  sampleSize: z.number().int().positive().optional(),
  methodology: z.string().min(1).optional(),
  url: z.string().url().startsWith('https://'),
  reportUrl: z.string().url().startsWith('https://').optional(),
  people: z
    .array(
      z.object({
        personId: z.string().uuid(),
        name: z.string().min(1),
        results: z
          .array(
            z.object({
              indicator: z.string().min(1),
              base: z.string().min(1),
              values: z
                .array(z.object({ label: z.string().min(1), percent: z.number().min(0).max(100) }))
                .min(1),
              note: z.string().min(1).optional(),
              page: z.number().int().positive().optional(),
            }),
          )
          .min(1),
      }),
    )
    .min(1),
});

export const personPollSchema = pollEditionSchema.omit({ people: true }).extend({
  person: pollEditionSchema.shape.people.element,
});
export type PollEdition = z.infer<typeof pollEditionSchema>;
export type PersonPoll = z.infer<typeof personPollSchema>;
