import { z } from 'zod';

const declarationItemSchema = z.object({
  title: z.string().min(1).max(300),
  details: z.string().max(800).optional(),
  amount: z
    .object({
      value: z.string().min(1).max(80),
      label: z.string().min(1).max(100),
    })
    .optional(),
});

export const patrimonyDeclarationSchema = z.object({
  personId: z.string().uuid(),
  nombre: z.string().min(1).max(180),
  role: z.enum(['diputado', 'senador']),
  declarationId: z.string().regex(/^\d{1,12}$/),
  date: z.string().date(),
  type: z.string().min(1).max(180),
  declaredOffice: z.string().min(1).max(220).optional(),
  officialUrl: z.string().url(),
  sourceUrl: z.string().url(),
  sourceDate: z.string().date().optional(),
  summary: z.object({
    properties: z.number().int().nonnegative(),
    vehicles: z.number().int().nonnegative(),
    companies: z.number().int().nonnegative(),
    debt: z.string().max(80).nullable(),
  }),
  categories: z.array(
    z.object({
      id: z.string().regex(/^[A-Z0-9_]+$/),
      label: z.string().min(1).max(160),
      items: z.array(declarationItemSchema).min(1),
    }),
  ),
});

export type PatrimonyDeclaration = z.infer<typeof patrimonyDeclarationSchema>;
