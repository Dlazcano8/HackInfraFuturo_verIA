/** Unique place where default model ids are defined. Read via env elsewhere. */
export const DEFAULT_MODEL_JUDGE = 'claude-sonnet-4-20250514';
export const DEFAULT_MODEL_FAST = 'claude-haiku-4-5-20251001';

export function getModelJudge(): string {
  return process.env.VERIA_MODEL_JUDGE ?? DEFAULT_MODEL_JUDGE;
}

export function getModelFast(): string {
  return process.env.VERIA_MODEL_FAST ?? DEFAULT_MODEL_FAST;
}

export function getEmbeddingProviderName(): string {
  return process.env.EMBEDDING_PROVIDER ?? 'placeholder';
}
