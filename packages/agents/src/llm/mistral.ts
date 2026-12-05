import { getModelFast, getModelJudge } from '../config.js';
import type { ChatMessage, ChatOptions, LlmClient } from './types.js';

const MISTRAL_CHAT_URL = 'https://api.mistral.ai/v1/chat/completions';

type MistralChatResponse = {
  choices?: Array<{
    message?: { content?: string | null };
  }>;
  error?: { message?: string };
};

function resolveModel(options?: ChatOptions): string {
  if (!options?.model || options.model === 'judge') {
    return getModelJudge();
  }
  if (options.model === 'fast') {
    return getModelFast();
  }
  return options.model;
}

export class MistralLlmClient implements LlmClient {
  readonly provider = 'mistral';

  constructor(private readonly apiKey: string) {
    if (!apiKey) {
      throw new Error(
        'Missing MISTRAL_API_KEY. Set it in .env (local) or Render dashboard. Never commit the key.',
      );
    }
  }

  async chat(messages: ChatMessage[], options: ChatOptions = {}): Promise<string> {
    const model = resolveModel(options);
    const res = await fetch(MISTRAL_CHAT_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: options.temperature ?? 0.2,
        max_tokens: options.maxTokens ?? 1024,
      }),
    });

    const raw = (await res.json()) as MistralChatResponse;
    if (!res.ok) {
      const detail = raw.error?.message ?? res.statusText;
      throw new Error(`Mistral chat failed (${res.status}): ${detail}`);
    }

    const content = raw.choices?.[0]?.message?.content?.trim();
    if (!content) {
      throw new Error('Mistral chat returned empty content.');
    }
    return content;
  }
}

export function createMistralClient(apiKey = process.env.MISTRAL_API_KEY ?? ''): MistralLlmClient {
  return new MistralLlmClient(apiKey);
}
