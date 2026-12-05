import type { Claim, Verdict } from '@veria/shared';

export type FactcheckStep =
  | { type: 'extract'; claims: Claim[] }
  | { type: 'evidence'; claimId: string; sourceIds: string[] }
  | { type: 'verdict'; verdict: Verdict }
  | { type: 'done' };

export type FactcheckInput = {
  text: string;
  speakerId?: string;
  kbId?: string;
};

export async function runFactcheck(_input: FactcheckInput): Promise<AsyncIterable<FactcheckStep>> {
  throw new Error('not implemented');
}
