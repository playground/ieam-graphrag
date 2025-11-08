import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { config } from '../config';
import { getNeo4jClient, closeNeo4jClient } from '../graph/neo4j-client';
import { createEmbeddingProvider } from '../embeddings';
import { QueryProcessor } from '../graphrag/query-processor';
import { logInfo, logError } from '../utils/logger';

const app = express();

// Middleware
app.use(cors());
app.use(express.json());

// Request logging middleware
app.use((req: Request, _res: Response, next: NextFunction) => {
  logInfo(`${req.method} ${req.path}`, {
    query: req.query,
    body: req.method === 'POST' ? req.body : undefined,
  });
  next();
});

// Initialize services
let queryProcessor: QueryProcessor;
let neo4jClient: ReturnType<typeof getNeo4jClient>;

/**
 * Initialize services
 */
async function initializeServices() {
  try {
    logInfo('Initializing services...');

    // Initialize Neo4j client
    neo4jClient = getNeo4jClient();
    const connected = await neo4jClient.testConnection();

    if (!connected) {
      throw new Error('Failed to connect to Neo4j');
    }

    // Initialize embedding provider
    const embeddingProvider = createEmbeddingProvider();

    // Initialize query processor
    queryProcessor = new QueryProcessor(neo4jClient, embeddingProvider);

    logInfo('Services initialized successfully');
  } catch (error) {
    logError('Failed to initialize services', error as Error);
    throw error;
  }
}

/**
 * Health check endpoint
 */
app.get('/api/health', async (_req: Request, res: Response) => {
  try {
    const neo4jConnected = await neo4jClient.testConnection();

    res.json({
      status: 'healthy',
      neo4j: neo4jConnected ? 'connected' : 'disconnected',
      embedding: config.embedding.provider,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    res.status(500).json({
      status: 'unhealthy',
      error: (error as Error).message,
    });
  }
});

/**
 * Query endpoint
 */
app.post('/api/query', async (req: Request, res: Response) => {
  try {
    const { query, maxResults = 5, includeGraph = false } = req.body;

    if (!query || typeof query !== 'string') {
      return res.status(400).json({
        error: 'Query parameter is required and must be a string',
      });
    }

    // Check for user-provided OpenAI key in headers
    const userOpenAIKey = req.headers['x-openai-key'] as string | undefined;

    // If using OpenAI and user provided a key, create a new embedding provider
    let customEmbeddingProvider;
    
    if (config.embedding.provider === 'openai' && userOpenAIKey) {
      logInfo('Using user-provided OpenAI key for this request');
      customEmbeddingProvider = createEmbeddingProvider(userOpenAIKey);
    }

    const result = await queryProcessor.processQuery(
      query,
      maxResults,
      includeGraph,
      customEmbeddingProvider
    );

    return res.json(result);
  } catch (error) {
    logError('Query processing failed', error as Error);
    return res.status(500).json({
      error: 'Failed to process query',
      message: (error as Error).message,
    });
  }
});

/**
 * Graph statistics endpoint
 */
app.get('/api/graph/stats', async (req: Request, res: Response) => {
  try {
    const stats = await neo4jClient.getStatistics();
    res.json(stats);
  } catch (error) {
    logError('Failed to get graph statistics', error as Error);
    res.status(500).json({
      error: 'Failed to get graph statistics',
      message: (error as Error).message,
    });
  }
});

/**
 * Entity search endpoint
 */
app.get('/api/graph/search', async (req: Request, res: Response) => {
  try {
    const { q, limit = 10 } = req.query;

    if (!q || typeof q !== 'string') {
      return res.status(400).json({
        error: 'Query parameter "q" is required',
      });
    }

    const entities = await queryProcessor.searchEntities(
      q,
      parseInt(limit as string, 10)
    );

    return res.json({
      query: q,
      results: entities,
      count: entities.length,
    });
  } catch (error) {
    logError('Entity search failed', error as Error);
    return res.status(500).json({
      error: 'Failed to search entities',
      message: (error as Error).message,
    });
  }
});

/**
 * Get document by ID
 */
app.get('/api/documents/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const cypher = `
      MATCH (d:Document {id: $id})
      OPTIONAL MATCH (d)-[:HAS_SECTION]->(s:Section)
      RETURN d, collect(s) as sections
    `;

    const result = await neo4jClient.executeQuery(cypher, { id });

    if (result.records.length === 0) {
      return res.status(404).json({
        error: 'Document not found',
      });
    }

    const record = result.records[0]!;
    const document = record.get('d').properties;
    const sections = record.get('sections').map((s: any) => s.properties);

    return res.json({
      document,
      sections,
    });
  } catch (error) {
    logError('Failed to get document', error as Error);
    return res.status(500).json({
      error: 'Failed to get document',
      message: (error as Error).message,
    });
  }
});

/**
 * Error handling middleware
 */
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  logError('Unhandled error', err);
  res.status(500).json({
    error: 'Internal server error',
    message: err.message,
  });
});

/**
 * 404 handler
 */
app.use((req: Request, res: Response) => {
  res.status(404).json({
    error: 'Not found',
    path: req.path,
  });
});

/**
 * Start server
 */
export async function startServer() {
  try {
    // Initialize services
    await initializeServices();

    // Start listening
    const server = app.listen(config.server.port, config.server.host, () => {
      console.log('\n=== HCM GraphRAG Server ===');
      console.log(`Server running at http://${config.server.host}:${config.server.port}`);
      console.log(`\nEndpoints:`);
      console.log(`  POST   /api/query          - Query documentation`);
      console.log(`  GET    /api/graph/stats    - Graph statistics`);
      console.log(`  GET    /api/graph/search   - Search entities`);
      console.log(`  GET    /api/documents/:id  - Get document by ID`);
      console.log(`  GET    /api/health         - Health check`);
      console.log('\nPress Ctrl+C to stop\n');

      logInfo('Server started', {
        host: config.server.host,
        port: config.server.port,
      });
    });

    // Graceful shutdown
    process.on('SIGTERM', async () => {
      console.log('\nShutting down gracefully...');
      server.close(async () => {
        await closeNeo4jClient();
        console.log('Server closed');
        process.exit(0);
      });
    });

    process.on('SIGINT', async () => {
      console.log('\nShutting down gracefully...');
      server.close(async () => {
        await closeNeo4jClient();
        console.log('Server closed');
        process.exit(0);
      });
    });

    return server;
  } catch (error) {
    logError('Failed to start server', error as Error);
    throw error;
  }
}

export default app;

// Made with Bob
