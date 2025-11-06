import axios from 'axios';
import { EmbeddingProvider } from './base';
import { logInfo, logError } from '../utils/logger';
import { retryWithBackoff } from '../utils/helpers';

/**
 * Ollama embedding provider
 */
export class OllamaEmbeddingProvider implements EmbeddingProvider {
  private baseUrl: string;
  private model: string;
  private dimension: number;

  constructor(baseUrl: string, model: string = 'nomic-embed-text') {
    this.baseUrl = baseUrl;
    this.model = model;
    this.dimension = this.getModelDimension(model);
  }

  /**
   * Generate embedding for a single text
   */
  async embedText(text: string): Promise<number[]> {
    try {
      const response = await retryWithBackoff(async () => {
        return await axios.post(
          `${this.baseUrl}/api/embeddings`,
          {
            model: this.model,
            prompt: text,
          },
          {
            timeout: 60000, // 60 seconds
          }
        );
      });

      if (!response.data.embedding) {
        throw new Error('No embedding returned from Ollama');
      }

      return response.data.embedding;
    } catch (error) {
      logError('Failed to generate embedding with Ollama', error as Error, {
        model: this.model,
        textLength: text.length,
      });
      throw error;
    }
  }

  /**
   * Generate embeddings for multiple texts
   */
  async embedTexts(texts: string[]): Promise<number[][]> {
    logInfo(`Generating ${texts.length} embeddings with Ollama`);

    const embeddings: number[][] = [];

    // Process in batches to avoid overwhelming the server
    const batchSize = 10;
    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize);
      const batchEmbeddings = await Promise.all(
        batch.map(text => this.embedText(text))
      );
      embeddings.push(...batchEmbeddings);

      if (i + batchSize < texts.length) {
        logInfo(`Progress: ${i + batchSize}/${texts.length} embeddings generated`);
      }
    }

    logInfo(`Completed generating ${embeddings.length} embeddings`);
    return embeddings;
  }

  /**
   * Get the dimension of embeddings
   */
  getDimension(): number {
    return this.dimension;
  }

  /**
   * Get the model name
   */
  getModelName(): string {
    return this.model;
  }

  /**
   * Check if Ollama is available
   */
  async checkAvailability(): Promise<boolean> {
    try {
      const response = await axios.get(`${this.baseUrl}/api/tags`, {
        timeout: 5000,
      });

      const models = response.data.models || [];
      const modelExists = models.some(
        (m: any) => m.name === this.model || m.name.startsWith(`${this.model}:`)
      );

      if (!modelExists) {
        logError(`Model ${this.model} not found in Ollama`, new Error('Model not found'));
        return false;
      }

      logInfo('Ollama is available', { model: this.model });
      return true;
    } catch (error) {
      logError('Failed to connect to Ollama', error as Error, {
        baseUrl: this.baseUrl,
      });
      return false;
    }
  }

  /**
   * Get model dimension based on model name
   */
  private getModelDimension(model: string): number {
    // Common Ollama embedding model dimensions
    const dimensions: Record<string, number> = {
      'nomic-embed-text': 768,
      'mxbai-embed-large': 1024,
      'all-minilm': 384,
    };

    for (const [key, dim] of Object.entries(dimensions)) {
      if (model.includes(key)) {
        return dim;
      }
    }

    // Default dimension
    return 768;
  }
}

// Made with Bob
