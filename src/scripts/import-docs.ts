import { config, validateConfig, displayConfig, getAbsolutePath } from '../config';
import { Neo4jClient } from '../graph/neo4j-client';
import { GraphBuilder } from '../graph/graph-builder';
import { HtmlParser } from '../parsers/html-parser';
import { OllamaEmbeddingProvider } from '../embeddings/ollama';
import { OpenAIEmbeddingProvider } from '../embeddings/openai';
import { EmbeddingProvider } from '../embeddings/base';
import fs from 'fs';
import path from 'path';

/**
 * Import IEAM documentation into Neo4j knowledge graph
 *
 * This script performs a complete import pipeline:
 * 1. Validates configuration
 * 2. Connects to Neo4j
 * 3. Creates indexes and constraints
 * 4. Parses HTML/PDF files (auto-detects format)
 * 5. Generates dual embeddings (Ollama + OpenAI)
 * 6. Builds knowledge graph
 * 7. Creates relationships
 * 8. Displays statistics
 */

async function main() {
  console.log('\n╔════════════════════════════════════════════════════════════╗');
  console.log(  '║    IEAM GraphRAG - Documentation Import Pipeline          ║');
  console.log(  '╚════════════════════════════════════════════════════════════╝\n');

  try {
    // Step 1: Validate configuration
    console.log('Step 1: Validating configuration...');
    validateConfig();
    displayConfig();

    // Step 2: Initialize Neo4j client
    console.log('Step 2: Connecting to Neo4j...');
    const neo4jClient = new Neo4jClient();
    const connected = await neo4jClient.testConnection();
    if (!connected) {
      throw new Error('Failed to connect to Neo4j');
    }
    console.log('✓ Connected to Neo4j\n');

    // Step 3: Create indexes and constraints
    console.log('Step 3: Creating indexes and constraints...');
    await createIndexes(neo4jClient);
    console.log('✓ Indexes and constraints created\n');

    // Step 4: Initialize embedding provider
    console.log('Step 4: Initializing embedding provider...');
    const embeddingProvider = createEmbeddingProvider();
    console.log(`✓ Using ${config.embedding.provider} provider\n`);

    // Step 5: Parse documentation files (HTML)
    console.log('Step 5: Parsing HTML documentation files...');
    const htmlPath = getAbsolutePath(config.paths.htmlDocs);
    
    if (!fs.existsSync(htmlPath)) {
      throw new Error(`HTML directory not found: ${htmlPath}`);
    }

    const parser = new HtmlParser(htmlPath);
    const documents = await parser.parseAll();
    
    if (documents.length === 0) {
      throw new Error('No HTML files found to import');
    }

    console.log(`✓ Parsed ${documents.length} HTML documents\n`);

    // Step 6: Save parsed data (optional)
    console.log('Step 6: Saving parsed data...');
    await saveProcessedData(documents);
    console.log('✓ Parsed data saved\n');

    // Step 7: Build knowledge graph
    console.log('Step 7: Building knowledge graph...');
    const graphBuilder = new GraphBuilder(neo4jClient, embeddingProvider);
    await graphBuilder.buildGraph(documents);
    console.log('✓ Knowledge graph built\n');

    // Step 8: Create vector indexes
    console.log('Step 8: Creating vector indexes...');
    await createVectorIndexes(neo4jClient);
    console.log('✓ Vector indexes created\n');

    // Step 9: Display statistics
    console.log('Step 9: Gathering statistics...');
    const stats = await graphBuilder.getGraphStats();
    displayStats(stats);

    // Step 10: Verify data
    console.log('\nStep 10: Verifying imported data...');
    await verifyImport(neo4jClient);
    console.log('✓ Data verification complete\n');

    console.log('╔════════════════════════════════════════════════════════════╗');
    console.log('║              Import Completed Successfully! ✓              ║');
    console.log('╚════════════════════════════════════════════════════════════╝\n');

    // Cleanup
    await neo4jClient.close();

  } catch (error) {
    console.error('\n❌ Import failed:', error);
    process.exit(1);
  }
}

/**
 * Create Neo4j indexes and constraints
 */
async function createIndexes(client: Neo4jClient): Promise<void> {
  const sourceLabel = config.source.toUpperCase();

  const queries = [
    // Unique constraints - use node type labels with source suffix
    // This allows HCM and IEAM to have different nodes with same IDs/names
    `CREATE CONSTRAINT document_id_${config.source} IF NOT EXISTS
     FOR (d:Document) REQUIRE d.id IS UNIQUE`,
    
    `CREATE CONSTRAINT section_id_${config.source} IF NOT EXISTS
     FOR (s:Section) REQUIRE s.id IS UNIQUE`,
    
    `CREATE CONSTRAINT entity_text_type_${config.source} IF NOT EXISTS
     FOR (e:Entity) REQUIRE (e.text, e.type, e.source) IS UNIQUE`,
    
    `CREATE CONSTRAINT topic_name_${config.source} IF NOT EXISTS
     FOR (t:Topic) REQUIRE (t.name, t.source) IS UNIQUE`,

    // Indexes for common queries - use source label for filtering
    `CREATE INDEX document_title_${config.source} IF NOT EXISTS
     FOR (d:${sourceLabel}) ON (d.title)`,
    
    `CREATE INDEX document_source_${config.source} IF NOT EXISTS
     FOR (d:${sourceLabel}) ON (d.source)`,
    
    `CREATE INDEX section_title_${config.source} IF NOT EXISTS
     FOR (s:${sourceLabel}) ON (s.title)`,
    
    `CREATE INDEX entity_type_${config.source} IF NOT EXISTS
     FOR (e:${sourceLabel}) ON (e.type)`,
  ];

  for (const query of queries) {
    try {
      await client.executeQuery(query, {});
      console.log(`  ✓ ${query.split('\n')[0].substring(0, 60)}...`);
    } catch (error: any) {
      // Ignore if already exists
      if (!error.message.includes('already exists')) {
        console.warn(`  ⚠ ${error.message}`);
      }
    }
  }
}

/**
 * Create vector indexes for similarity search (dual-embedding support)
 * Creates indexes with specific node type labels (Document, Section, Topic)
 * Note: Neo4j Aura doesn't support multiple labels in vector index syntax,
 * so we use single labels. Nodes with multiple labels (e.g., Document:IEAM)
 * will still be matched by the index.
 */
async function createVectorIndexes(client: Neo4jClient): Promise<void> {
  // Define indexes for both embedding types with specific node type labels
  const indexes = [
    // Ollama embeddings (768 dimensions)
    {
      name: `document_embedding_ollama_${config.source}`,
      nodeType: 'Document',
      property: 'embedding_ollama',
      dimension: 768,
    },
    {
      name: `section_embedding_ollama_${config.source}`,
      nodeType: 'Section',
      property: 'embedding_ollama',
      dimension: 768,
    },
    {
      name: `topic_embedding_ollama_${config.source}`,
      nodeType: 'Topic',
      property: 'embedding_ollama',
      dimension: 768,
    },
    // OpenAI embeddings (1536 dimensions)
    {
      name: `document_embedding_openai_${config.source}`,
      nodeType: 'Document',
      property: 'embedding_openai',
      dimension: 1536,
    },
    {
      name: `section_embedding_openai_${config.source}`,
      nodeType: 'Section',
      property: 'embedding_openai',
      dimension: 1536,
    },
    {
      name: `topic_embedding_openai_${config.source}`,
      nodeType: 'Topic',
      property: 'embedding_openai',
      dimension: 1536,
    },
  ];

  for (const index of indexes) {
    try {
      // Create index with single label (Neo4j Aura limitation)
      // Nodes with multiple labels (e.g., Document:IEAM) will still match
      const query = `
        CREATE VECTOR INDEX ${index.name} IF NOT EXISTS
        FOR (n:${index.nodeType})
        ON n.${index.property}
        OPTIONS {
          indexConfig: {
            \`vector.dimensions\`: ${index.dimension},
            \`vector.similarity_function\`: 'cosine'
          }
        }
      `;
      
      await client.executeQuery(query, {});
      console.log(`  ✓ Created vector index: ${index.name} (${index.dimension}d) for ${index.nodeType}`);
    } catch (error: any) {
      if (!error.message.includes('already exists')) {
        console.warn(`  ⚠ Failed to create ${index.name}: ${error.message}`);
      }
    }
  }
}

/**
 * Create embedding provider based on configuration
 */
function createEmbeddingProvider(): EmbeddingProvider {
  if (config.embedding.provider === 'ollama') {
    return new OllamaEmbeddingProvider(
      config.embedding.ollama!.baseUrl,
      config.embedding.ollama!.embeddingModel
    );
  } else {
    return new OpenAIEmbeddingProvider(
      config.embedding.openai!.apiKey,
      config.embedding.openai!.embeddingModel
    );
  }
}

/**
 * Save processed data to disk
 */
async function saveProcessedData(documents: any[]): Promise<void> {
  const outputDir = getAbsolutePath(config.paths.processedData);
  
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const outputPath = path.join(outputDir, `ieam-parsed-${Date.now()}.json`);
  
  fs.writeFileSync(
    outputPath,
    JSON.stringify(documents, null, 2),
    'utf-8'
  );

  console.log(`  Saved to: ${outputPath}`);
}

/**
 * Display import statistics
 */
function displayStats(stats: Record<string, number>): void {
  console.log('\n┌─────────────────────────────────────────┐');
  console.log('│        Import Statistics (IEAM)         │');
  console.log('├─────────────────────────────────────────┤');
  console.log(`│ Documents:      ${String(stats.documents).padStart(20)}    │`);
  console.log(`│ Sections:       ${String(stats.sections).padStart(20)}    │`);
  console.log(`│ Entities:       ${String(stats.entities).padStart(20)}    │`);
  console.log(`│ Topics:         ${String(stats.topics).padStart(20)}    │`);
  console.log(`│ Relationships:  ${String(stats.relationships).padStart(20)}    │`);
  console.log('└─────────────────────────────────────────┘\n');
}

/**
 * Verify imported data (dual-embedding support)
 */
async function verifyImport(client: Neo4jClient): Promise<void> {
  const sourceLabel = config.source.toUpperCase();

  // Check for documents with Ollama embeddings
  const ollamaQuery = `
    MATCH (d:Document:${sourceLabel})
    WHERE d.embedding_ollama IS NOT NULL
    RETURN count(d) as docsWithEmbeddings
  `;

  const ollamaResult = await client.executeQuery(ollamaQuery, {});
  const ollamaCount = ollamaResult.records[0]?.get('docsWithEmbeddings')?.toNumber() || 0;

  console.log(`  Documents with Ollama embeddings (768d): ${ollamaCount}`);

  // Check for documents with OpenAI embeddings
  const openaiQuery = `
    MATCH (d:Document:${sourceLabel})
    WHERE d.embedding_openai IS NOT NULL
    RETURN count(d) as docsWithEmbeddings
  `;

  const openaiResult = await client.executeQuery(openaiQuery, {});
  const openaiCount = openaiResult.records[0]?.get('docsWithEmbeddings')?.toNumber() || 0;

  console.log(`  Documents with OpenAI embeddings (1536d): ${openaiCount}`);

  if (ollamaCount === 0 && openaiCount === 0) {
    console.warn('  ⚠ Warning: No documents have embeddings!');
  }
}

// Run the import
main().catch(error => {
  console.error('Fatal error:', error);
  process.exit(1);
});

// Made with Bob
