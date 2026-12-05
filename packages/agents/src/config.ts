/** Unique place where default model ids live. Do not hardcode elsewhere. */

export type LlmProviderName = 'mistral' | 'anthropic';

export const DEFAULT_LLM_PROVIDER: LlmProviderName = 'mistral';

/** Mistral defaults (hackathon). */
export const DEFAULT_MISTRAL_MODEL_JUDGE = 'mistral-small-latest';
export const DEFAULT_MISTRAL_MODEL_FAST = 'mistral-small-latest';

/** Anthropic defaults (optional fallback). */
export const DEFAULT_ANTHROPIC_MODEL_JUDGE = 'claude-sonnet-4-20250514';
export const DEFAULT_ANTHROPIC_MODEL_FAST = 'claude-haiku-4-5-20251001';

/** @deprecated Prefer provider-aware getters below. */
export const DEFAULT_MODEL_JUDGE = DEFAULT_MISTRAL_MODEL_JUDGE;
/** @deprecated Prefer provider-aware getters below. */
export const DEFAULT_MODEL_FAST = DEFAULT_MISTRAL_MODEL_FAST;

export function getLlmProvider(): LlmProviderName {
  const raw = (process.env.LLM_PROVIDER ?? DEFAULT_LLM_PROVIDER).toLowerCase();
  if (raw === 'anthropic' || raw === 'mistral') {
    return raw;
  }
  console.warn(`Unknown LLM_PROVIDER="${raw}"; falling back to mistral.`);
  return 'mistral';
}

export function getModelJudge(): string {
  if (process.env.VERIA_MODEL_JUDGE) {
    return process.env.VERIA_MODEL_JUDGE;
  }
  return getLlmProvider() === 'anthropic'
    ? DEFAULT_ANTHROPIC_MODEL_JUDGE
    : DEFAULT_MISTRAL_MODEL_JUDGE;
}

export function getModelFast(): string {
  if (process.env.VERIA_MODEL_FAST) {
    return process.env.VERIA_MODEL_FAST;
  }
  return getLlmProvider() === 'anthropic'
    ? DEFAULT_ANTHROPIC_MODEL_FAST
    : DEFAULT_MISTRAL_MODEL_FAST;
}

export function getEmbeddingProviderName(): string {
  return process.env.EMBEDDING_PROVIDER ?? 'placeholder';
}

export function models() {
  return {
    provider: getLlmProvider(),
    judge: getModelJudge(),
    fast: getModelFast(),
  };
}
