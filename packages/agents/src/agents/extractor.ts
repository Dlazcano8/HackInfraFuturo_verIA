import type { Claim } from '@veria/shared';

export type ExtractorInput = {
  text: string;
  speakerId?: string;
};

export async function extractClaims(_input: ExtractorInput): Promise<Claim[]> {
  throw new Error('not implemented');
}
