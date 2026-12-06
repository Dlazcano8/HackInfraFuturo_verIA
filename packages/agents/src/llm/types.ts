export type ChatRole = 'system' | 'user' | 'assistant';

export type ChatMessage = {
  role: ChatRole;
  content: string;
};

export type ChatOptions = {
  /** Prefer 'judge' | 'fast', or pass an explicit model id. */
  model?: 'judge' | 'fast' | (string & {});
  temperature?: number;
  maxTokens?: number;
  /** Inkling default is high and can spend the whole budget before any answer. */
  reasoningEffort?: 'none' | 'minimal' | 'low' | 'medium' | 'high';
  timeoutMs?: number;
};

export interface LlmClient {
  readonly provider: string;
  chat(messages: ChatMessage[], options?: ChatOptions): Promise<string>;
}
