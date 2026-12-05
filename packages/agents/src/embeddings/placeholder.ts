import type { EmbeddingProvider } from './types.js';

/** Deterministic zero-ish embeddings for hackathon bootstrapping. */
export class PlaceholderEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'placeholder';
  readonly dimensions = 1024;

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => {
      const vec = new Array<number>(this.dimensions).fill(0);
      for (let i = 0; i < text.length; i++) {
        const idx = i % this.dimensions;
        vec[idx] = (vec[idx] ?? 0) + (text.charCodeAt(i) % 31) / 31;
      }
      return vec;
    });
  }
}
