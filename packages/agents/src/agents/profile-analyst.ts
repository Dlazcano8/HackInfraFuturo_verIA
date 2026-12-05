import type { Persona } from '@veria/shared';

export type ProfileAnalystInput = {
  personId: string;
};

export type ProfileInsight = {
  persona: Persona;
  summary: string;
  riskFlags: string[];
};

export async function analyzeProfile(_input: ProfileAnalystInput): Promise<ProfileInsight> {
  throw new Error('not implemented');
}
