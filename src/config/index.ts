import dotenv from 'dotenv';
import path from 'path';

// Load environment variables
dotenv.config();

export interface AppConfig {
  server: {
    port: number;
    host: string;
  };
  neo4j: {
    uri: string;
    username: string;
    password: string;
    database: string;
  };
  embedding: {
    provider: 'ollama' | 'openai';
    ollama?: {
      baseUrl: string;
      embeddingModel: string;
      llmModel: string;
    };
    openai?: {
      apiKey: string;
      embeddingModel: string;
      llmModel: string;
    };
  };
  paths: {
    pdfDocs: string;
    htmlDocs: string;
    processedData: string;
    logs: string;
  };
  graph: {
    chunkSize: number;
    chunkOverlap: number;
    similarityThreshold: number;
    maxGraphDepth: number;
    batchSize: number;
  };
  logging: {
    level: string;
    file: string;
  };
  source: string; // "hcm" for this project
}

/**
 * Application configuration for IEAM GraphRAG
 */
export const config: AppConfig = {
  server: {
    port: parseInt(process.env.PORT || '8080', 10),
    host: process.env.HOST || '0.0.0.0',
  },
  neo4j: {
    uri: process.env.NEO4J_URI || 'neo4j://localhost:7687',
    username: process.env.NEO4J_USERNAME || 'neo4j',
    password: process.env.NEO4J_PASSWORD || '',
    database: process.env.NEO4J_DATABASE || 'neo4j',
  },
  embedding: {
    provider: (process.env.EMBEDDING_PROVIDER as 'ollama' | 'openai') || 'ollama',
    ollama: {
      baseUrl: process.env.OLLAMA_BASE_URL || 'http://localhost:11434',
      embeddingModel: process.env.OLLAMA_EMBEDDING_MODEL || 'nomic-embed-text',
      llmModel: process.env.OLLAMA_LLM_MODEL || 'llama3.2:3b',
    },
    openai: {
      apiKey: process.env.OPENAI_API_KEY || '',
      embeddingModel: process.env.OPENAI_EMBEDDING_MODEL || 'text-embedding-3-small',
      llmModel: process.env.OPENAI_LLM_MODEL || 'gpt-4',
    },
  },
  paths: {
    pdfDocs: process.env.PDF_DOCS_PATH || './data/pdf-files',
    htmlDocs: process.env.HTML_DOCS_PATH || './data/ieam-html',
    processedData: process.env.PROCESSED_DATA_PATH || './data/processed',
    logs: process.env.LOG_DIR || './logs',
  },
  graph: {
    chunkSize: parseInt(process.env.CHUNK_SIZE || '1000', 10),
    chunkOverlap: parseInt(process.env.CHUNK_OVERLAP || '200', 10),
    similarityThreshold: parseFloat(process.env.SIMILARITY_THRESHOLD || '0.75'),
    maxGraphDepth: parseInt(process.env.MAX_GRAPH_DEPTH || '3', 10),
    batchSize: parseInt(process.env.BATCH_SIZE || '100', 10),
  },
  logging: {
    level: process.env.LOG_LEVEL || 'info',
    file: process.env.LOG_FILE || './logs/app.log',
  },
  source: 'ieam', // IEAM source identifier
};

/**
 * Validate configuration
 */
export function validateConfig(): void {
  const errors: string[] = [];

  if (!config.neo4j.uri) {
    errors.push('NEO4J_URI is required');
  }
  if (!config.neo4j.password) {
    errors.push('NEO4J_PASSWORD is required');
  }

  if (config.embedding.provider === 'openai' && !config.embedding.openai?.apiKey) {
    errors.push('OPENAI_API_KEY is required when using OpenAI provider');
  }

  if (!config.paths.pdfDocs) {
    errors.push('PDF_DOCS_PATH is required');
  }

  if (errors.length > 0) {
    throw new Error(`Configuration validation failed:\n${errors.join('\n')}`);
  }

  console.log('✓ Configuration validated successfully');
}

export function getAbsolutePath(relativePath: string): string {
  return path.resolve(process.cwd(), relativePath);
}

export function displayConfig(): void {
  console.log('\n=== IEAM GraphRAG Configuration ===');
  console.log(`Server: ${config.server.host}:${config.server.port}`);
  console.log(`Neo4j: ${config.neo4j.uri} (database: ${config.neo4j.database})`);
  console.log(`Source Label: ${config.source.toUpperCase()}`);
  console.log(`Embedding Provider: ${config.embedding.provider}`);
  if (config.embedding.provider === 'ollama') {
    console.log(`  Ollama URL: ${config.embedding.ollama?.baseUrl}`);
    console.log(`  Embedding Model: ${config.embedding.ollama?.embeddingModel}`);
    console.log(`  LLM Model: ${config.embedding.ollama?.llmModel}`);
  } else {
    console.log(`  Embedding Model: ${config.embedding.openai?.embeddingModel}`);
    console.log(`  LLM Model: ${config.embedding.openai?.llmModel}`);
  }
  console.log(`PDF Docs Path: ${config.paths.pdfDocs}`);
  console.log(`Chunk Size: ${config.graph.chunkSize}`);
  console.log(`Similarity Threshold: ${config.graph.similarityThreshold}`);
  console.log('====================\n');
}

// Made with Bob
