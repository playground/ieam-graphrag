import { config, validateConfig } from '../config';
import { Neo4jClient } from '../graph/neo4j-client';
import readline from 'readline';

/**
 * Clean IEAM data from Neo4j graph database
 * 
 * This script removes all nodes and relationships with the :IEAM label,
 * allowing for a fresh import without affecting other products in the same database.
 */

async function main() {
  console.log('\n╔════════════════════════════════════════════════════════════╗');
  console.log(  '║          IEAM GraphRAG - Clean Graph Database              ║');
  console.log(  '╚════════════════════════════════════════════════════════════╝\n');

  try {
    // Validate configuration
    validateConfig();

    // Initialize Neo4j client
    console.log('Connecting to Neo4j...');
    const neo4jClient = new Neo4jClient();
    const connected = await neo4jClient.testConnection();
    
    if (!connected) {
      throw new Error('Failed to connect to Neo4j');
    }
    console.log('✓ Connected to Neo4j\n');

    // Get current statistics
    console.log('Current IEAM data statistics:');
    const stats = await getHCMStats(neo4jClient);
    displayStats(stats);

    if (stats.totalNodes === 0) {
      console.log('\n✓ No IEAM data found. Nothing to clean.');
      await neo4jClient.close();
      return;
    }

    // Confirm deletion
    const confirmed = await confirmDeletion();
    
    if (!confirmed) {
      console.log('\n✗ Operation cancelled by user.');
      await neo4jClient.close();
      return;
    }

    // Delete IEAM data
    console.log('\nDeleting IEAM data...');
    await deleteHCMData(neo4jClient);
    console.log('✓ IEAM data deleted successfully\n');

    // Verify deletion
    console.log('Verifying deletion...');
    const afterStats = await getHCMStats(neo4jClient);
    displayStats(afterStats);

    if (afterStats.totalNodes === 0) {
      console.log('\n✓ All IEAM data has been removed.');
    } else {
      console.warn('\n⚠ Warning: Some IEAM data may still exist.');
    }

    // Cleanup
    await neo4jClient.close();

    console.log('\n╔════════════════════════════════════════════════════════════╗');
    console.log(  '║              Clean Operation Completed! ✓                  ║');
    console.log(  '╚════════════════════════════════════════════════════════════╝\n');

  } catch (error) {
    console.error('\n❌ Clean operation failed:', error);
    process.exit(1);
  }
}

/**
 * Get IEAM data statistics
 */
async function getHCMStats(client: Neo4jClient): Promise<Record<string, number>> {
  const sourceLabel = config.source.toUpperCase();

  const query = `
    MATCH (d:${sourceLabel})
    WHERE d:Document
    WITH count(d) as docCount
    MATCH (s:${sourceLabel})
    WHERE s:Section
    WITH docCount, count(s) as sectionCount
    MATCH (e:${sourceLabel})
    WHERE e:Entity
    WITH docCount, sectionCount, count(e) as entityCount
    MATCH (t:${sourceLabel})
    WHERE t:Topic
    WITH docCount, sectionCount, entityCount, count(t) as topicCount
    MATCH (n:${sourceLabel})
    WITH docCount, sectionCount, entityCount, topicCount, count(n) as totalNodes
    MATCH ()-[r]->()
    WHERE any(label IN labels(startNode(r)) WHERE label = '${sourceLabel}')
    RETURN docCount, sectionCount, entityCount, topicCount, totalNodes, count(r) as relationshipCount
  `;

  try {
    const result = await client.executeQuery(query, {});
    const record = result.records[0];

    if (!record) {
      return {
        documents: 0,
        sections: 0,
        entities: 0,
        topics: 0,
        totalNodes: 0,
        relationships: 0,
      };
    }

    return {
      documents: record.get('docCount')?.toNumber() || 0,
      sections: record.get('sectionCount')?.toNumber() || 0,
      entities: record.get('entityCount')?.toNumber() || 0,
      topics: record.get('topicCount')?.toNumber() || 0,
      totalNodes: record.get('totalNodes')?.toNumber() || 0,
      relationships: record.get('relationshipCount')?.toNumber() || 0,
    };
  } catch (error) {
    // If query fails, return zeros
    return {
      documents: 0,
      sections: 0,
      entities: 0,
      topics: 0,
      totalNodes: 0,
      relationships: 0,
    };
  }
}

/**
 * Display statistics
 */
function displayStats(stats: Record<string, number>): void {
  console.log('┌─────────────────────────────────────────┐');
  console.log('│         IEAM Data Statistics            │');
  console.log('├─────────────────────────────────────────┤');
  console.log(`│ Documents:      ${String(stats.documents).padStart(20)}    │`);
  console.log(`│ Sections:       ${String(stats.sections).padStart(20)}    │`);
  console.log(`│ Entities:       ${String(stats.entities).padStart(20)}    │`);
  console.log(`│ Topics:         ${String(stats.topics).padStart(20)}    │`);
  console.log(`│ Total Nodes:    ${String(stats.totalNodes).padStart(20)}    │`);
  console.log(`│ Relationships:  ${String(stats.relationships).padStart(20)}    │`);
  console.log('└─────────────────────────────────────────┘');
}

/**
 * Confirm deletion with user
 */
async function confirmDeletion(): Promise<boolean> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question('\n⚠️  This will DELETE all IEAM data. Are you sure? (yes/no): ', (answer) => {
      rl.close();
      resolve(answer.toLowerCase() === 'yes');
    });
  });
}

/**
 * Delete all IEAM data
 */
async function deleteHCMData(client: Neo4jClient): Promise<void> {
  const sourceLabel = config.source.toUpperCase();

  // Delete in batches to avoid memory issues
  const batchSize = 1000;
  let deletedCount = 0;

  while (true) {
    const query = `
      MATCH (n:${sourceLabel})
      WITH n LIMIT ${batchSize}
      DETACH DELETE n
      RETURN count(n) as deleted
    `;

    const result = await client.executeQuery(query, {});
    const deleted = result.records[0]?.get('deleted')?.toNumber() || 0;
    deletedCount += deleted;

    if (deleted > 0) {
      console.log(`  Deleted ${deletedCount} nodes...`);
    }

    if (deleted < batchSize) {
      break;
    }
  }

  console.log(`  Total deleted: ${deletedCount} nodes`);
}

// Run the clean operation
main().catch(error => {
  console.error('Fatal error:', error);
  process.exit(1);
});

// Made with Bob