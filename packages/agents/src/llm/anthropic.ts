import Anthropic from '@anthropic-ai/sdk';
import { getModelFast, getModelJudge } from '../config.js';
import type { ChatMessage, ChatOptions, LlmClient } from './types.js';

function resolveModel(options?: ChatOptions): string {
  if (!options?.model || options.model === 'judge') {
    return getModelJudge();
  }
  if (options.model === 'fast') {
    return getModelFast();
  }
  return options.model;
}

export class AnthropicLlmClient implements LlmClient {
  readonly provider = 'anthropic';
  private readonly client: Anthropic;

  constructor(apiKey: string) {
    if (!apiKey) {
      throw new Error(
        'Missing ANTHROPIC_API_KEY. Set it in .env (local) or Render dashboard. Never commit the key.',
      );
    }
    this.client = new Anthropic({ apiKey });
  }

  async chat(messages: ChatMessage[], options: ChatOptions = {}): Promise<string> {
    const model = resolveModel(options);
    const system = messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');
    const turns = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
      }));

    const res = await this.client.messages.create({
      model,
      max_tokens: options.maxTokens ?? 1024,
      temperature: options.temperature ?? 0.2,
      system: system || undefined,
      messages: turns.length > 0 ? turns : [{ role: 'user', content: '' }],
    });

    const text = res.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n')
      .trim();

    if (!text) {
      throw new Error('Anthropic chat returned empty content.');
    }
    return text;
  }
}

export function createAnthropicClient(
  apiKey = process.env.ANTHROPIC_API_KEY ?? '',
): AnthropicLlmClient {
  return new AnthropicLlmClient(apiKey);
}

/** @deprecated Prefer createLlmClient() / getLlmClient(). */
export function getAnthropicClient(): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Missing ANTHROPIC_API_KEY. Set it in .env (local) or Render dashboard. Never commit the key.',
    );
  }
  return new Anthropic({ apiKey });
}
