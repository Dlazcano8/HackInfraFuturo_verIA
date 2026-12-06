import type { Bill } from '../../packages/shared/dist/index.js';

export function fetchLegislativeDocument(
  url: string,
  fetcher?: typeof fetch,
  signal?: AbortSignal,
): Promise<string>;
export function createBillImporter(options?: {
  fetchDocument?: (url: string) => Promise<string>;
  onSenateError?: (bulletin: string, error: unknown) => void;
}): Promise<{
  editorialIds: string[];
  read(bulletin: string, existing?: Bill | null): Promise<Bill>;
}>;
