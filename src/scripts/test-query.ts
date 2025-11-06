import { getNeo4jClient, closeNeo4jClient } from '../graph/neo4j-client';
import { createEmbeddingProvider } from '../embeddings';
import { QueryProcessor } from '../graphrag/query-processor';
import { validateConfig } from '../config';

/**
 * Test query functionality
 */
async function testQuery() {
  try {
    console.log('\n=== Testing Query Functionality ===\n');

    // Validate config
    validateConfig();

    // Initialize services
    console.log('Initializing services...');
    const neo4jClient = getNeo4jClient();
    const embeddingProvider = createEmbeddingProvider();
    const queryProcessor = new QueryProcessor(neo4jClient, embeddingProvider);
    console.log('✓ Services initialized\n');

    // Test queries
    const testQueries = [
      'How to register an edge node in IEAM?',
      'What is the management hub?',
      'How to deploy a service?',
    ];

    for (const query of testQueries) {
      console.log(`\nQuery: "${query}"`);
      console.log('Processing...\n');

      const result = await queryProcessor.processQuery(query, 3, false);

      console.log('Answer:');
      console.log(result.answer);
      console.log('\nSources:');
      result.sources.forEach((source, idx) => {
        console.log(`  ${idx + 1}. ${source.title} (relevance: ${source.relevance.toFixed(2)})`);
        console.log(`     ${source.url}`);
      });
      console.log(`\nProcessing time: ${result.processingTime}ms`);
      console.log('---');
    }

    console.log('\n✓ Query test completed\n');
  } catch (error) {
    console.error('✗ Query test failed:', error);
    process.exit(1);
  } finally {
    await closeNeo4jClient();
  }
}

// Run test
testQuery();

// Made with Bob
