export {
  DEFAULT_LLM_PROVIDER,
  DEFAULT_MODEL_JUDGE,
  DEFAULT_MODEL_FAST,
  DEFAULT_MISTRAL_MODEL_JUDGE,
  DEFAULT_MISTRAL_MODEL_FAST,
  DEFAULT_ANTHROPIC_MODEL_JUDGE,
  DEFAULT_ANTHROPIC_MODEL_FAST,
  DEFAULT_VELUM_MODEL_JUDGE,
  DEFAULT_VELUM_MODEL_FAST,
  getLlmProvider,
  getModelJudge,
  getModelFast,
  getEmbeddingProviderName,
  models,
  type LlmProviderName,
} from './config.js';

export {
  chat,
  createLlmClient,
  getLlmClient,
  resetLlmClient,
  createMistralClient,
  createAnthropicClient,
  getAnthropicClient,
  createVelumClient,
  DEFAULT_VELUM_BASE_URL,
  type ChatMessage,
  type ChatOptions,
  type ChatRole,
  type LlmClient,
} from './llm/client.js';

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
export {
  claimsAttendance,
  claimsPastSpeech,
  claimsUniversal,
  classifySentence,
  screenSentence,
  suggestSentenceSource,
} from './agents/sentence-screen.js';
export { evidenceForSpokenClaim, factcheckSpokenSentence, parseSentencePlan } from './agents/spoken-factcheck.js';
export { assembleChatEvidence, declarationTitle, foldName, personIdsNamed, type NamedPerson } from './declarations.js';
export { analyzeNews } from './agents/news.js';
export { verifyChatMessage } from './agents/verification-chat.js';
export {
  answerGeneralChat,
  parseMissionPlan,
  GENERAL_TOOLS,
  type GeneralChatTurn,
  type GeneralToolCall,
  type GeneralToolName,
} from './agents/general-chat.js';
export { gatherEvidence, type EvidenceInput, type EvidenceResult } from './agents/evidence.js';
export { judgeClaim, judgeEvidence, type JudgeInput } from './agents/judge.js';
export {
  analyzeProfile,
  type ProfileAnalystInput,
  type ProfileInsight,
} from './agents/profile-analyst.js';

export * from './tools/index.js';
