export {
  DEFAULT_MODEL_JUDGE,
  DEFAULT_MODEL_FAST,
  getModelJudge,
  getModelFast,
  getEmbeddingProviderName,
} from './config.js';

export { getAnthropicClient, models } from './llm/client.js';

export {
  createEmbeddingProvider,
  PlaceholderEmbeddingProvider,
  type EmbeddingProvider,
} from './embeddings/index.js';

export {
  runFactcheck,
  type FactcheckInput,
  type FactcheckStep,
} from './orchestrator/index.js';

export { extractClaims, type ExtractorInput } from './agents/extractor.js';
export { gatherEvidence, type EvidenceInput, type EvidenceResult } from './agents/evidence.js';
export { judgeClaim, type JudgeInput } from './agents/judge.js';
export {
  analyzeProfile,
  type ProfileAnalystInput,
  type ProfileInsight,
} from './agents/profile-analyst.js';

export * from './tools/index.js';
