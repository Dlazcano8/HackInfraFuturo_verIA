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
};

export interface LlmClient {
  readonly provider: string;
  chat(messages: ChatMessage[], options?: ChatOptions): Promise<string>;
}
