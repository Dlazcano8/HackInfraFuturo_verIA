export type QueryGraphArgs = {
  personId?: string;
  relationType?: string;
  depth?: number;
};

export type GraphEdge = {
  fromId: string;
  toId: string;
  type: string;
  weight?: number;
};

/** Tool definition stub — wire to relations table later. */
export async function queryGraph(_args: QueryGraphArgs): Promise<GraphEdge[]> {
  throw new Error('not implemented');
}

export const queryGraphToolDef = {
  name: 'query_graph',
  description: 'Query political actor interaction graph',
  parameters: {
    type: 'object',
    properties: {
      personId: { type: 'string' },
      relationType: { type: 'string' },
      depth: { type: 'number' },
    },
  },
} as const;
