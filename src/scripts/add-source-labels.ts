import { getNeo4jClient, closeNeo4jClient } from '../graph/neo4j-client';
import { validateConfig } from '../config';
import { logInfo } from '../utils/logger';

/**
 * Add source labels to existing IEAM data
 * This allows multiple products to coexist in the same Neo4j instance
 */
async function addSourceLabels() {
  try {
    console.log('\n=== Adding Source Labels to IEAM Data ===\n');

    // Validate config
    validateConfig();

    // Get Neo4j client
    const client = getNeo4jClient();
    const connected = await client.testConnection();

    if (!connected) {
      throw new Error('Failed to connect to Neo4j');
    }

    console.log('✓ Connected to Neo4j\n');

    // Get current statistics
    console.log('Current graph statistics:');
    const beforeStats = await client.getStatistics();
    console.log(`  Documents: ${beforeStats.nodes.Document || 0}`);
    console.log(`  Sections: ${beforeStats.nodes.Section || 0}`);
    console.log(`  Entities: ${beforeStats.nodes.Entity || 0}`);
    console.log(`  Topics: ${beforeStats.nodes.Topic || 0}\n`);

    // Step 1: Add IEAM label to Document nodes
    console.log('Step 1: Adding IEAM label to Document nodes...');
    const docResult = await client.executeQuery(`
      MATCH (d:Document)
      WHERE NOT d:IEAM
      SET d:IEAM, d.source = 'ieam'
      RETURN count(d) as count
    `);
    const docCount = docResult.records[0]?.get('count').toNumber() || 0;
    console.log(`✓ Added IEAM label to ${docCount} documents\n`);

    // Step 2: Add IEAM label to Section nodes
    console.log('Step 2: Adding IEAM label to Section nodes...');
    const sectionResult = await client.executeQuery(`
      MATCH (s:Section)
      WHERE NOT s:IEAM
      SET s:IEAM, s.source = 'ieam'
      RETURN count(s) as count
    `);
    const sectionCount = sectionResult.records[0]?.get('count').toNumber() || 0;
    console.log(`✓ Added IEAM label to ${sectionCount} sections\n`);

    // Step 3: Add IEAM label to Entity nodes
    console.log('Step 3: Adding IEAM label to Entity nodes...');
    const entityResult = await client.executeQuery(`
      MATCH (e:Entity)
      WHERE NOT e:IEAM
      SET e:IEAM, e.source = 'ieam'
      RETURN count(e) as count
    `);
    const entityCount = entityResult.records[0]?.get('count').toNumber() || 0;
    console.log(`✓ Added IEAM label to ${entityCount} entities\n`);

    // Step 4: Add IEAM label to Topic nodes
    console.log('Step 4: Adding IEAM label to Topic nodes...');
    const topicResult = await client.executeQuery(`
      MATCH (t:Topic)
      WHERE NOT t:IEAM
      SET t:IEAM, t.source = 'ieam'
      RETURN count(t) as count
    `);
    const topicCount = topicResult.records[0]?.get('count').toNumber() || 0;
    console.log(`✓ Added IEAM label to ${topicCount} topics\n`);

    // Verify the changes
    console.log('Verifying changes...');
    const verifyResult = await client.executeQuery(`
      MATCH (n)
      WHERE n:IEAM
      RETURN labels(n)[0] as type, count(n) as count
    `);

    console.log('\nNodes with IEAM label:');
    verifyResult.records.forEach((record: any) => {
      const type = record.get('type');
      const count = record.get('count').toNumber();
      console.log(`  ${type}: ${count}`);
    });

    // Show example queries
    console.log('\n=== Migration Complete ===\n');
    console.log('You can now query IEAM data specifically:');
    console.log('\nExample Cypher queries:');
    console.log('  // Query only IEAM documents');
    console.log('  MATCH (d:Document:IEAM) RETURN d LIMIT 10');
    console.log('\n  // Query only IEAM entities');
    console.log('  MATCH (e:Entity:IEAM) RETURN e.name, e.type');
    console.log('\n  // Count IEAM vs HCM documents (after HCM import)');
    console.log('  MATCH (d:Document)');
    console.log('  RETURN d.source as source, count(d) as count');
    console.log('\n  // Find relationships between IEAM and HCM');
    console.log('  MATCH (ieam:Entity:IEAM)-[r:RELATES_TO]-(hcm:Entity:HCM)');
    console.log('  RETURN ieam.name, hcm.name, r.similarity\n');

    logInfo('Source labels added successfully', {
      documents: docCount,
      sections: sectionCount,
      entities: entityCount,
      topics: topicCount,
    });

  } catch (error) {
    console.error('\n❌ Migration failed:', error);
    process.exit(1);
  } finally {
    await closeNeo4jClient();
  }
}

// Run migration
addSourceLabels();

// Made with Bob
