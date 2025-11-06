import { OpenAIEmbeddings } from '@langchain/openai';
import { EmbeddingProvider } from './base';
import { logInfo, logError } from '../utils/logger';
import { retryWithBackoff } from '../utils/helpers';

/**
 * OpenAI embedding provider
 */
export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  private embeddings: OpenAIEmbeddings;
  private model: string;
  private dimension: number;

  constructor(apiKey: string, model: string = 'text-embedding-3-small') {
    this.model = model;
    this.dimension = this.getModelDimension(model);

    this.embeddings = new OpenAIEmbeddings({
      openAIApiKey: apiKey,
      modelName: model,
    });
  }

  /**
   * Generate embedding for a single text
   */
  async embedText(text: string): Promise<number[]> {
    try {
      const embedding = await retryWithBackoff(async () => {
        return await this.embeddings.embedQuery(text);
      });

      return embedding;
    } catch (error) {
      logError('Failed to generate embedding with OpenAI', error as Error, {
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
    logInfo(`Generating ${texts.length} embeddings with OpenAI`);

    try {
      const embeddings = await retryWithBackoff(async () => {
        return await this.embeddings.embedDocuments(texts);
      });

      logInfo(`Completed generating ${embeddings.length} embeddings`);
      return embeddings;
    } catch (error) {
      logError('Failed to generate embeddings with OpenAI', error as Error, {
        model: this.model,
        count: texts.length,
      });
      throw error;
    }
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
   * Get model dimension based on model name
   */
  private getModelDimension(model: string): number {
    const dimensions: Record<string, number> = {
      'text-embedding-3-small': 1536,
      'text-embedding-3-large': 3072,
      'text-embedding-ada-002': 1536,
    };

    return dimensions[model] || 1536;
  }
}

// Made with Bob
