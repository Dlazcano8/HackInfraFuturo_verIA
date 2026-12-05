import type { Claim, Source, Verdict } from '@veria/shared';

export type JudgeInput = {
  claim: Claim;
  evidence: Source[];
};

export async function judgeClaim(_input: JudgeInput): Promise<Verdict> {
  throw new Error('not implemented');
}
