import { getNeo4jClient, closeNeo4jClient } from '../graph/neo4j-client';
import { config, validateConfig } from '../config';

/**
 * Test Neo4j connection
 */
async function testNeo4j() {
  try {
    console.log('\n=== Testing Neo4j Connection ===\n');

    // Validate config
    validateConfig();

    console.log(`Connecting to: ${config.neo4j.uri}`);
    console.log(`Database: ${config.neo4j.database}`);
    console.log(`Username: ${config.neo4j.username}\n`);

    // Get client
    const client = getNeo4jClient();

    // Test connection
    const connected = await client.testConnection();

    if (connected) {
      console.log('✓ Successfully connected to Neo4j\n');

      // Get statistics
      console.log('Getting graph statistics...');
      const stats = await client.getStatistics();

      console.log('\nGraph Statistics:');
      console.log('  Nodes:');
      Object.entries(stats.nodes).forEach(([label, count]) => {
        console.log(`    ${label}: ${count}`);
      });
      console.log(`  Total Nodes: ${stats.totalNodes}`);

      console.log('\n  Relationships:');
      Object.entries(stats.relationships).forEach(([type, count]) => {
        console.log(`    ${type}: ${count}`);
      });
      console.log(`  Total Relationships: ${stats.totalRelationships}\n`);

      console.log('✓ Neo4j connection test passed\n');
    } else {
      console.error('✗ Failed to connect to Neo4j\n');
      process.exit(1);
    }
  } catch (error) {
    console.error('✗ Neo4j connection test failed:', error);
    process.exit(1);
  } finally {
    await closeNeo4jClient();
  }
}

// Run test
testNeo4j();

// Made with Bob
