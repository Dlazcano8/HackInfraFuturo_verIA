import type { Claim, Source } from '@veria/shared';

export type EvidenceInput = {
  claim: Claim;
  kbId?: string;
  topK?: number;
};

export type EvidenceResult = {
  claimId: string;
  sources: Source[];
};

export async function gatherEvidence(_input: EvidenceInput): Promise<EvidenceResult> {
  throw new Error('not implemented');
}
