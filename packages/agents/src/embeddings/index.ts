import { getEmbeddingProviderName } from '../config.js';
import { PlaceholderEmbeddingProvider } from './placeholder.js';
import type { EmbeddingProvider } from './types.js';

export type { EmbeddingProvider } from './types.js';
export { PlaceholderEmbeddingProvider } from './placeholder.js';

export function createEmbeddingProvider(): EmbeddingProvider {
  const name = getEmbeddingProviderName();
  switch (name) {
    case 'placeholder':
      return new PlaceholderEmbeddingProvider();
    default:
      console.warn(
        `Unknown EMBEDDING_PROVIDER="${name}"; falling back to placeholder. Set a real provider later.`,
      );
      return new PlaceholderEmbeddingProvider();
  }
}
