export type SearchKbArgs = {
  query: string;
  kbId?: string;
  topK?: number;
};

export type SearchKbHit = {
  sourceId: string;
  chunkId: string;
  content: string;
  score: number;
};

/** Tool definition stub — wire to pgvector later. */
export async function searchKb(_args: SearchKbArgs): Promise<SearchKbHit[]> {
  throw new Error('not implemented');
}

export const searchKbToolDef = {
  name: 'search_kb',
  description: 'Semantic search over knowledge-base source chunks',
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
