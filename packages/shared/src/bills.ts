import { z } from 'zod';

const url = z.string().url().startsWith('https://');
export const bulletinSchema = z.string().regex(/^\d{3,6}-\d{2}$/);
export const voteOptions = [
  'A favor',
  'En contra',
  'Abstención',
  'Dispensado',
  'No votó',
  'Ausente',
  'Pareo',
  'Inhabilitado',
  'Otra opción',
] as const;
export const billBallotSchema = z.object({
  legislatorId: z.string().min(1),
  personId: z.string().uuid().optional(),
  name: z.string().min(1),
  partyCode: z.string().min(1).optional(),
  partyName: z.string().min(1).optional(),
  affiliationSource: url.optional(),
  option: z.enum(voteOptions),
  officialOption: z.string().min(1),
});
export const billVoteSchema = z.object({
  id: z.string().min(1),
  chamber: z.enum(['Cámara', 'Senado']),
  date: z.string().date(),
  label: z.string().min(1),
  subject: z.string().min(1),
  sourceLabel: z.string().min(1).optional(),
  result: z.string().min(1),
  url,
  totals: z.object({
    for: z.number().int().nonnegative(),
    against: z.number().int().nonnegative(),
    abstentions: z.number().int().nonnegative(),
    excused: z.number().int().nonnegative(),
  }),
  ballots: z.array(billBallotSchema),
});

const reference = z.object({
  title: z.string().min(1),
  date: z.string().date().optional(),
  url,
  summary: z.string().min(1),
});
export const billSummarySchema = z.object({
  bulletin: bulletinSchema,
  title: z.string().min(1),
  summary: z.string().min(1),
  status: z.string().min(1),
  origin: z.string().min(1),
  introducedAt: z.string().date(),
  activityAt: z.string().date(),
  url,
});
export const billSchema = billSummarySchema.extend({
  timeline: z.array(z.object({ date: z.string().date(), label: z.string().min(1), url })),
  votes: z.array(billVoteSchema),
  news: z.array(reference),
  statements: z.array(
    reference.extend({ name: z.string().min(1), personId: z.string().uuid().optional() }),
  ),
});
export const billProfileVoteSchema = z.object({
  bill: billSummarySchema.pick({ bulletin: true, title: true }),
  vote: billVoteSchema.omit({ ballots: true }),
  ballots: z.array(billBallotSchema),
});
export type Bill = z.infer<typeof billSchema>;
export type BillVote = z.infer<typeof billVoteSchema>;
export type BillProfileVote = z.infer<typeof billProfileVoteSchema>;

export function groupBillBallots(ballots: BillVote['ballots']) {
  const groups = new Map<string | undefined, BillVote['ballots']>();
  for (const ballot of ballots) {
    const members = groups.get(ballot.partyCode) ?? [];
    members.push(ballot);
    groups.set(ballot.partyCode, members);
  }
  return [...groups]
    .sort(([a], [b]) => (a ? (b ? a.localeCompare(b) : -1) : b ? 1 : 0))
    .map(([partyCode, members]) => ({
      partyCode,
      partyName: members[0]?.partyName,
      members,
      counts: voteOptions.map((option) => ({
        option,
        count: members.filter((ballot) => ballot.option === option).length,
      })),
    }));
}
