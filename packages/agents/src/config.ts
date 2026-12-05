/** Unique place where default model ids live. Do not hardcode elsewhere. */

export type LlmProviderName = 'mistral' | 'anthropic' | 'velum';

export const DEFAULT_LLM_PROVIDER: LlmProviderName = 'mistral';

/** Mistral defaults (hackathon). */
export const DEFAULT_MISTRAL_MODEL_JUDGE = 'mistral-small-latest';
export const DEFAULT_MISTRAL_MODEL_FAST = 'mistral-small-latest';

/** Anthropic defaults (optional fallback). */
export const DEFAULT_ANTHROPIC_MODEL_JUDGE = 'claude-sonnet-4-20250514';
export const DEFAULT_ANTHROPIC_MODEL_FAST = 'claude-haiku-4-5-20251001';

/** Velum Inkling defaults (OpenAI-compatible). */
export const DEFAULT_VELUM_MODEL_JUDGE = 'inkling-2-mini';
export const DEFAULT_VELUM_MODEL_FAST = 'inkling-2-mini';

/** @deprecated Prefer provider-aware getters below. */
export const DEFAULT_MODEL_JUDGE = DEFAULT_MISTRAL_MODEL_JUDGE;
/** @deprecated Prefer provider-aware getters below. */
export const DEFAULT_MODEL_FAST = DEFAULT_MISTRAL_MODEL_FAST;

export function getLlmProvider(): LlmProviderName {
  const raw = (process.env.LLM_PROVIDER ?? DEFAULT_LLM_PROVIDER).toLowerCase();
  if (raw === 'anthropic' || raw === 'mistral' || raw === 'velum') {
    return raw;
  }
  console.warn(`Unknown LLM_PROVIDER="${raw}"; falling back to mistral.`);
  return 'mistral';
}

export function getModelJudge(): string {
  if (process.env.VERIA_MODEL_JUDGE) {
    return process.env.VERIA_MODEL_JUDGE;
  }
  const provider = getLlmProvider();
  if (provider === 'anthropic') return DEFAULT_ANTHROPIC_MODEL_JUDGE;
  if (provider === 'velum') return DEFAULT_VELUM_MODEL_JUDGE;
  return DEFAULT_MISTRAL_MODEL_JUDGE;
}

export function getModelFast(): string {
  if (process.env.VERIA_MODEL_FAST) {
    return process.env.VERIA_MODEL_FAST;
  }
  const provider = getLlmProvider();
  if (provider === 'anthropic') return DEFAULT_ANTHROPIC_MODEL_FAST;
  if (provider === 'velum') return DEFAULT_VELUM_MODEL_FAST;
  return DEFAULT_MISTRAL_MODEL_FAST;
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
