import type { SourceKind } from '@veria/shared';
import { CHILE_NEWS_KB_ID, findEvidence, type Db, type EvidenceScope } from '@veria/db';

export type SearchKbArgs = {
  query: string;
  kbId?: string;
  topK?: number;
  scope?: EvidenceScope;
  kinds?: SourceKind[];
  includeFirecrawl?: boolean;
  personIds?: string[];
};

export type SearchKbHit = Awaited<ReturnType<typeof findEvidence>>[number];

export function searchKb(args: SearchKbArgs, db: Db): Promise<SearchKbHit[]> {
  return findEvidence(
    db,
    args.query,
    args.kbId ?? CHILE_NEWS_KB_ID,
    Math.min(20, Math.max(1, Math.trunc(args.topK ?? 5))),
    { kinds: args.kinds, scope: args.scope, includeFirecrawl: args.includeFirecrawl, personIds: args.personIds },
  );
}

export const searchKbToolDef = {
  name: 'search_kb',
  description: 'Spanish text search over knowledge-base source chunks',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string' },
      kbId: { type: 'string' },
      topK: { type: 'number' },
    },
    required: ['query'],
  },
} as const;
