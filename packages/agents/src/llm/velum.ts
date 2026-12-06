import { getModelFast, getModelJudge } from '../config.js';
import type { ChatMessage, ChatOptions, LlmClient } from './types.js';

/**
 * Velum Inkling — OpenAI-compatible chat completions.
 * Dashboard: https://velum.sh / baseURL típico: https://inkling.velum.sh/v1
 * (También sirve Velum Router si ponés VELUM_BASE_URL + key vr_…)
 */
export const DEFAULT_VELUM_BASE_URL = 'https://inkling.velum.sh/v1';

type OpenAiChatResponse = {
  choices?: Array<{
    message?: { content?: string | null };
  }>;
  error?: { message?: string; type?: string };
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

export class VelumLlmClient implements LlmClient {
  readonly provider = 'velum';

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string = process.env.VELUM_BASE_URL ?? DEFAULT_VELUM_BASE_URL,
  ) {
    if (!apiKey) {
      throw new Error(
        'Missing VELUM_API_KEY. Copiá la clave rk_live_… del dashboard Velum a .env. Never commit the key.',
      );
    }
  }

  async chat(messages: ChatMessage[], options: ChatOptions = {}): Promise<string> {
    const model = resolveModel(options);
    const url = `${this.baseUrl.replace(/\/$/, '')}/chat/completions`;
    const res = await fetch(url, {
      method: 'POST',
      signal: AbortSignal.timeout(options.timeoutMs ?? 45_000),
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: options.temperature ?? 0.2,
        // Inkling spends many tokens on hidden reasoning; keep headroom for content.
        max_tokens: options.maxTokens ?? 2048,
        ...(options.reasoningEffort ? { reasoning_effort: options.reasoningEffort } : {}),
      }),
    });

    const raw = (await res.json()) as OpenAiChatResponse & {
      choices?: Array<{
        message?: { content?: string | null; reasoning?: string | null };
        finish_reason?: string | null;
      }>;
      usage?: { completion_tokens_details?: { reasoning_tokens?: number } };
    };
    if (!res.ok) {
      const detail = raw.error?.message ?? res.statusText;
      throw new Error(`Velum chat failed (${res.status}): ${detail}`);
    }

    const choice = raw.choices?.[0];
    const content = choice?.message?.content?.trim();
    if (!content) {
      const reasoningTokens = raw.usage?.completion_tokens_details?.reasoning_tokens;
      throw new Error(
        `Velum chat returned empty content (finish=${choice?.finish_reason ?? 'n/a'}, reasoning_tokens=${reasoningTokens ?? 'n/a'}). Subí maxTokens — Inkling gasta presupuesto en reasoning.`,
      );
    }
    return content;
  }
}

export function createVelumClient(
  apiKey = process.env.VELUM_API_KEY ?? '',
  baseUrl = process.env.VELUM_BASE_URL ?? DEFAULT_VELUM_BASE_URL,
): VelumLlmClient {
  return new VelumLlmClient(apiKey, baseUrl);
}
