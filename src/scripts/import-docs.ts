import { config, validateConfig, displayConfig } from '../config';
import { HtmlParser } from '../parsers/html-parser';
import { createEmbeddingProvider } from '../embeddings';
import { getNeo4jClient, closeNeo4jClient } from '../graph/neo4j-client';
import { GraphBuilder } from '../graph/graph-builder';
import { logInfo, logError } from '../utils/logger';
import { writeJsonFile } from '../utils/helpers';
import * as path from 'path';

/**
 * Main import script
 */
async function importDocuments() {
  const startTime = Date.now();

  try {
    console.log('\n=== IEAM GraphRAG Import ===\n');

    // Step 1: Validate configuration
    console.log('Step 1: Validating configuration...');
    validateConfig();
    displayConfig();

    // Step 2: Test Neo4j connection
    console.log('Step 2: Testing Neo4j connection...');
    const neo4jClient = getNeo4jClient();
    const connected = await neo4jClient.testConnection();

    if (!connected) {
      throw new Error('Failed to connect to Neo4j');
    }
    console.log('✓ Connected to Neo4j\n');

    // Step 3: Initialize embedding provider
    console.log('Step 3: Initializing embedding provider...');
    const embeddingProvider = createEmbeddingProvider();
    console.log(`✓ Embedding provider initialized: ${config.embedding.provider}`);
    console.log(`  Model: ${embeddingProvider.getModelName()}`);
    console.log(`  Dimension: ${embeddingProvider.getDimension()}\n`);

    // Step 4: Parse HTML documents
    console.log('Step 4: Parsing HTML documents...');
    const parser = new HtmlParser(config.paths.htmlDocs);
    const documents = await parser.parseAll();

    if (documents.length === 0) {
      throw new Error('No documents found to import');
    }

    console.log(`✓ Parsed ${documents.length} documents\n`);

    // Save parsed documents
    const processedPath = path.join(config.paths.processedData, 'parsed_documents.json');
    writeJsonFile(processedPath, documents);
    console.log(`✓ Saved parsed documents to ${processedPath}\n`);

    // Step 5: Generate embeddings for documents
    console.log('Step 5: Generating document embeddings...');
    const documentTexts = documents.map(doc => doc.content);
    const documentEmbeddings = await embeddingProvider.embedTexts(documentTexts);

    // Add embeddings to documents
    documents.forEach((doc, idx) => {
      (doc as any).embedding = documentEmbeddings[idx];
    });

    console.log(`✓ Generated ${documentEmbeddings.length} document embeddings\n`);

    // Step 6: Initialize graph schema
    console.log('Step 6: Initializing graph schema...');
    const graphBuilder = new GraphBuilder(neo4jClient, embeddingProvider);
    await graphBuilder.initializeSchema();
    console.log('✓ Graph schema initialized\n');

    // Step 7: Create document nodes
    console.log('Step 7: Creating document nodes...');
    await graphBuilder.createDocumentNodes(documents);
    console.log('✓ Document nodes created\n');

    // Step 8: Create section nodes
    console.log('Step 8: Creating section nodes...');
    await graphBuilder.createSectionNodes(documents);
    console.log('✓ Section nodes created\n');

    // Step 9: Create section sequences
    console.log('Step 9: Creating section sequences...');
    await graphBuilder.createSectionSequence(documents);
    console.log('✓ Section sequences created\n');

    // Step 10: Extract and create entities
    console.log('Step 10: Extracting and creating entities...');
    await graphBuilder.createEntityNodes(documents);
    console.log('✓ Entity nodes created\n');

    // Step 11: Create MENTIONS relationships
    console.log('Step 11: Creating MENTIONS relationships...');
    await graphBuilder.createMentionsRelationships(documents);
    console.log('✓ MENTIONS relationships created\n');

    // Step 12: Create topic nodes
    console.log('Step 12: Creating topic nodes...');
    await graphBuilder.createTopicNodes();
    console.log('✓ Topic nodes created\n');

    // Step 13: Create similarity relationships
    console.log('Step 13: Creating similarity relationships...');
    await graphBuilder.createSimilarityRelationships();
    console.log('✓ Similarity relationships created\n');

    // Step 14: Get final statistics
    console.log('Step 14: Gathering statistics...');
    const stats = await neo4jClient.getStatistics();

    console.log('\n=== Import Complete ===\n');
    console.log('Graph Statistics:');
    console.log(`  Nodes:`);
    Object.entries(stats.nodes).forEach(([label, count]) => {
      console.log(`    ${label}: ${count}`);
    });
    console.log(`  Total Nodes: ${stats.totalNodes}`);
    console.log(`\n  Relationships:`);
    Object.entries(stats.relationships).forEach(([type, count]) => {
      console.log(`    ${type}: ${count}`);
    });
    console.log(`  Total Relationships: ${stats.totalRelationships}`);

    const duration = ((Date.now() - startTime) / 1000 / 60).toFixed(2);
    console.log(`\n✓ Import completed in ${duration} minutes\n`);

    logInfo('Import completed successfully', {
      duration: `${duration} minutes`,
      documents: documents.length,
      nodes: stats.totalNodes,
      relationships: stats.totalRelationships,
    });

  } catch (error) {
    console.error('\n❌ Import failed:', error);
    logError('Import failed', error as Error);
    process.exit(1);
  } finally {
    // Close Neo4j connection
    await closeNeo4jClient();
  }
}

// Run import if executed directly
if (require.main === module) {
  importDocuments()
    .then(() => {
      console.log('Exiting...');
      process.exit(0);
    })
    .catch(error => {
      console.error('Fatal error:', error);
      process.exit(1);
    });
}

export { importDocuments };

// Made with Bob
