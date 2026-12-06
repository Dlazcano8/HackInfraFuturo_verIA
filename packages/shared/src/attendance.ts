import { z } from 'zod';

export const attendanceChamberSchema = z.enum(['camara', 'senado']);

export const attendanceMonthSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  present: z.number().int().min(0),
  justified: z.number().int().min(0),
  absent: z.number().int().min(0),
});

export const attendanceJustificationSchema = z.object({
  reason: z.string().min(1),
  sessions: z.number().int().min(1),
});

export const congressAttendanceSchema = z.object({
  personId: z.string().uuid(),
  nombre: z.string().min(1),
  chamber: attendanceChamberSchema,
  role: z.enum(['diputado', 'senador']),
  present: z.number().int().min(0),
  justified: z.number().int().min(0),
  absent: z.number().int().min(0),
  computable: z.number().int().min(0),
  rate: z.number().min(0).max(1),
  months: z.array(attendanceMonthSchema).default([]),
  justifications: z.array(attendanceJustificationSchema).default([]),
  sourceUrl: z.string().url(),
  officialSource: z.string().min(1),
  asOf: z.string().datetime(),
});

export type AttendanceChamber = z.infer<typeof attendanceChamberSchema>;
export type CongressAttendance = z.infer<typeof congressAttendanceSchema>;

export function attendanceSourceId(personId: string): string {
  return `asistencia-${personId}`;
}
