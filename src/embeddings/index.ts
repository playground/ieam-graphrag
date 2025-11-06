import { EmbeddingProvider } from './base';
import { OllamaEmbeddingProvider } from './ollama';
import { OpenAIEmbeddingProvider } from './openai';
import { config } from '../config';
import { logInfo } from '../utils/logger';

/**
 * Create embedding provider based on configuration
 */
export function createEmbeddingProvider(): EmbeddingProvider {
  const provider = config.embedding.provider;

  logInfo(`Creating embedding provider: ${provider}`);

  if (provider === 'ollama') {
    const { baseUrl, embeddingModel } = config.embedding.ollama!;
    return new OllamaEmbeddingProvider(baseUrl, embeddingModel);
  } else if (provider === 'openai') {
    const { apiKey, embeddingModel } = config.embedding.openai!;
    if (!apiKey) {
      throw new Error('OpenAI API key is required');
    }
    return new OpenAIEmbeddingProvider(apiKey, embeddingModel);
  } else {
    throw new Error(`Unsupported embedding provider: ${provider}`);
  }
}

export * from './base';
export * from './ollama';
export * from './openai';

// Made with Bob
