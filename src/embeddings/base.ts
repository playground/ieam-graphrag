/**
 * Base interface for embedding providers
 */
export interface EmbeddingProvider {
  /**
   * Generate embedding for a single text
   */
  embedText(text: string): Promise<number[]>;

  /**
   * Generate embeddings for multiple texts
   */
  embedTexts(texts: string[]): Promise<number[][]>;

  /**
   * Get the dimension of embeddings
   */
  getDimension(): number;

  /**
   * Get the model name
   */
  getModelName(): string;
}

/**
 * Embedding result
 */
export interface EmbeddingResult {
  text: string;
  embedding: number[];
  model: string;
  dimension: number;
}

// Made with Bob
