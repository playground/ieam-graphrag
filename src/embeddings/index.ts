import { EmbeddingProvider } from './base';
import { OllamaEmbeddingProvider } from './ollama';
import { OpenAIEmbeddingProvider } from './openai';
import { config } from '../config';
import { logInfo } from '../utils/logger';

/**
 * Create embedding provider based on configuration
 * @param userApiKey Optional user-provided API key (for OpenAI)
 */
export function createEmbeddingProvider(userApiKey?: string): EmbeddingProvider {
  const provider = config.embedding.provider;

  logInfo(`Creating embedding provider: ${provider}`, {
    userProvidedKey: !!userApiKey,
  });

  if (provider === 'ollama') {
    const { baseUrl, embeddingModel } = config.embedding.ollama!;
    return new OllamaEmbeddingProvider(baseUrl, embeddingModel);
  } else if (provider === 'openai') {
    const { embeddingModel } = config.embedding.openai!;
    
    // Priority: user-provided key > server config key
    const apiKey = userApiKey || config.embedding.openai!.apiKey;
    
    if (!apiKey) {
      throw new Error(
        'OpenAI API key is required. Provide via X-OpenAI-Key header or configure OPENAI_API_KEY environment variable.'
      );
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
