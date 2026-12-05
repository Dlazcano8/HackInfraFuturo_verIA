import Anthropic from '@anthropic-ai/sdk';
import { getModelFast, getModelJudge } from '../config.js';

let client: Anthropic | null = null;

export function getAnthropicClient(): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Missing ANTHROPIC_API_KEY. Set it in .env (local) or Render dashboard. Never commit the key.',
    );
  }
  if (!client) {
    client = new Anthropic({ apiKey });
  }
  return client;
}

export function models() {
  return {
    judge: getModelJudge(),
    fast: getModelFast(),
  };
}
