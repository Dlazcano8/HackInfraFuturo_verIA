import { getLlmProvider, models } from '../config.js';
import { createAnthropicClient, getAnthropicClient } from './anthropic.js';
import { createMistralClient } from './mistral.js';
import { createVelumClient } from './velum.js';
import type { ChatMessage, ChatOptions, LlmClient } from './types.js';

export type { ChatMessage, ChatOptions, ChatRole, LlmClient } from './types.js';
export { createMistralClient, MistralLlmClient } from './mistral.js';
export {
  createAnthropicClient,
  getAnthropicClient,
  AnthropicLlmClient,
} from './anthropic.js';
export { createVelumClient, VelumLlmClient, DEFAULT_VELUM_BASE_URL } from './velum.js';
export { models };

let cached: LlmClient | null = null;

/** Factory: picks provider from LLM_PROVIDER (default mistral). */
export function createLlmClient(): LlmClient {
  const provider = getLlmProvider();
  if (provider === 'anthropic') {
    return createAnthropicClient();
  }
  if (provider === 'velum') {
    return createVelumClient();
  }
  return createMistralClient();
}

/** Singleton for agents / API routes. */
export function getLlmClient(): LlmClient {
  if (!cached) {
    cached = createLlmClient();
  }
  return cached;
}

/** Convenience wrapper used by agents. */
export async function chat(messages: ChatMessage[], options?: ChatOptions): Promise<string> {
  return getLlmClient().chat(messages, options);
}

/** Reset cached client (tests / env changes). */
export function resetLlmClient(): void {
  cached = null;
}
