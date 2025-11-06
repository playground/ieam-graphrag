import { Neo4jClient } from './neo4j-client';
import { EmbeddingProvider } from '../embeddings';
import { ParsedDocument } from '../parsers/html-parser';
import { logInfo } from '../utils/logger';
import { batchArray } from '../utils/helpers';
import { config } from '../config';

/**
 * Graph builder for creating knowledge graph in Neo4j
 */
export class GraphBuilder {
  private neo4jClient: Neo4jClient;
  private embeddingProvider: EmbeddingProvider;

  constructor(neo4jClient: Neo4jClient, embeddingProvider: EmbeddingProvider) {
    this.neo4jClient = neo4jClient;
    this.embeddingProvider = embeddingProvider;
  }

  /**
   * Initialize graph schema
   */
  async initializeSchema(): Promise<void> {
    logInfo('Initializing graph schema...');

    // Create constraints
    await this.neo4jClient.createConstraints();

    // Create vector indexes
    const dimension = this.embeddingProvider.getDimension();
    await this.neo4jClient.createVectorIndex('Document', 'embedding', dimension);
    await this.neo4jClient.createVectorIndex('Section', 'embedding', dimension);
    await this.neo4jClient.createVectorIndex('Entity', 'embedding', dimension);

    logInfo('Graph schema initialized');
  }

  /**
   * Create document nodes with embeddings
   */
  async createDocumentNodes(documents: ParsedDocument[]): Promise<void> {
    logInfo(`Creating ${documents.length} document nodes...`);

    const batches = batchArray(documents, config.graph.batchSize);

    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i]!;
      logInfo(`Processing batch ${i + 1}/${batches.length}`);

      const queries = batch.map(doc => ({
        cypher: `
          CREATE (d:Document {
            id: $id,
            title: $title,
            url: $url,
            filePath: $filePath,
            content: $content,
            embedding: $embedding,
            wordCount: $wordCount,
            hasCodeBlocks: $hasCodeBlocks,
            hasTables: $hasTables,
            createdAt: datetime()
          })
        `,
        parameters: {
          id: doc.id,
          title: doc.title,
          url: doc.url,
          filePath: doc.filePath,
          content: doc.content,
          embedding: (doc as any).embedding || [],
          wordCount: doc.metadata.wordCount,
          hasCodeBlocks: doc.metadata.hasCodeBlocks,
          hasTables: doc.metadata.hasTables,
        },
      }));

      await this.neo4jClient.executeTransaction(queries);
    }

    logInfo('Document nodes created');
  }

  /**
   * Create section nodes with embeddings
   */
  async createSectionNodes(documents: ParsedDocument[]): Promise<void> {
    logInfo('Creating section nodes...');

    let totalSections = 0;

    for (const doc of documents) {
      if (doc.sections.length === 0) continue;

      // Generate embeddings for sections
      const sectionTexts = doc.sections.map(s => s.content);
      const embeddings = await this.embeddingProvider.embedTexts(sectionTexts);

      const queries = doc.sections.map((section, idx) => ({
        cypher: `
          MATCH (d:Document {id: $docId})
          CREATE (s:Section {
            id: $id,
            title: $title,
            content: $content,
            level: $level,
            order: $order,
            embedding: $embedding
          })
          CREATE (d)-[:HAS_SECTION]->(s)
        `,
        parameters: {
          docId: doc.id,
          id: section.id,
          title: section.title,
          content: section.content,
          level: section.level,
          order: section.order,
          embedding: embeddings[idx] || [],
        },
      }));

      await this.neo4jClient.executeTransaction(queries);
      totalSections += doc.sections.length;
    }

    logInfo(`Created ${totalSections} section nodes`);
  }

  /**
   * Create sequential relationships between sections
   */
  async createSectionSequence(documents: ParsedDocument[]): Promise<void> {
    logInfo('Creating section sequences...');

    for (const doc of documents) {
      if (doc.sections.length < 2) continue;

      const queries = [];
      for (let i = 0; i < doc.sections.length - 1; i++) {
        queries.push({
          cypher: `
            MATCH (s1:Section {id: $id1})
            MATCH (s2:Section {id: $id2})
            CREATE (s1)-[:NEXT]->(s2)
          `,
          parameters: {
            id1: doc.sections[i]!.id,
            id2: doc.sections[i + 1]!.id,
          },
        });
      }

      if (queries.length > 0) {
        await this.neo4jClient.executeTransaction(queries);
      }
    }

    logInfo('Section sequences created');
  }

  /**
   * Extract and create entity nodes
   */
  async createEntityNodes(documents: ParsedDocument[]): Promise<void> {
    logInfo('Extracting and creating entities...');

    const entityMap = new Map<string, { type: string; contexts: string[] }>();

    // Extract entities from all documents
    for (const doc of documents) {
      const content = doc.content.toLowerCase();

      // IEAM-specific entity patterns
      const patterns = [
        { regex: /edge\s+node/gi, type: 'Component' },
        { regex: /management\s+hub/gi, type: 'Component' },
        { regex: /agent/gi, type: 'Component' },
        { regex: /service/gi, type: 'Concept' },
        { regex: /policy/gi, type: 'Concept' },
        { regex: /deployment\s+pattern/gi, type: 'Concept' },
        { regex: /exchange/gi, type: 'Component' },
        { regex: /agreement/gi, type: 'Concept' },
        { regex: /workload/gi, type: 'Concept' },
        { regex: /hzn\s+\w+/gi, type: 'Command' },
      ];

      for (const pattern of patterns) {
        const matches = content.match(pattern.regex);
        if (matches) {
          matches.forEach(match => {
            const normalized = match.toLowerCase().trim();
            if (!entityMap.has(normalized)) {
              entityMap.set(normalized, { type: pattern.type, contexts: [] });
            }
            entityMap.get(normalized)!.contexts.push(doc.title);
          });
        }
      }
    }

    logInfo(`Found ${entityMap.size} unique entities`);

    // Create entity nodes
    const entities = Array.from(entityMap.entries());
    const batches = batchArray(entities, config.graph.batchSize);

    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i]!;
      logInfo(`Creating entity batch ${i + 1}/${batches.length}`);

      // Generate embeddings for entities
      const entityTexts = batch.map(([name]) => name);
      const embeddings = await this.embeddingProvider.embedTexts(entityTexts);

      const queries = batch.map(([name, data], idx) => ({
        cypher: `
          CREATE (e:Entity {
            id: randomUUID(),
            name: $name,
            type: $type,
            description: $description,
            embedding: $embedding,
            mentionCount: $mentionCount
          })
        `,
        parameters: {
          name,
          type: data.type,
          description: `Mentioned in: ${data.contexts.slice(0, 3).join(', ')}`,
          embedding: embeddings[idx] || [],
          mentionCount: data.contexts.length,
        },
      }));

      await this.neo4jClient.executeTransaction(queries);
    }

    logInfo('Entity nodes created');
  }

  /**
   * Create MENTIONS relationships between sections and entities
   */
  async createMentionsRelationships(documents: ParsedDocument[]): Promise<void> {
    logInfo('Creating MENTIONS relationships...');

    let totalRelationships = 0;

    for (const doc of documents) {
      for (const section of doc.sections) {
        const content = section.content.toLowerCase();

        // Find entities mentioned in this section
        const cypher = `
          MATCH (s:Section {id: $sectionId})
          MATCH (e:Entity)
          WHERE toLower(e.name) IN $mentionedEntities
          CREATE (s)-[:MENTIONS]->(e)
        `;

        // Extract entity names from content (simplified)
        const result = await this.neo4jClient.executeQuery(
          'MATCH (e:Entity) RETURN e.name as name'
        );

        const entityNames = result.records.map((r: any) => r.get('name').toLowerCase());
        const mentionedEntities = entityNames.filter(name =>
          content.includes(name)
        );

        if (mentionedEntities.length > 0) {
          await this.neo4jClient.executeQuery(cypher, {
            sectionId: section.id,
            mentionedEntities,
          });
          totalRelationships += mentionedEntities.length;
        }
      }
    }

    logInfo(`Created ${totalRelationships} MENTIONS relationships`);
  }

  /**
   * Create semantic similarity relationships
   */
  async createSimilarityRelationships(): Promise<void> {
    logInfo('Creating similarity relationships...');

    const threshold = config.graph.similarityThreshold;

    // Create document similarity relationships
    const docCypher = `
      MATCH (d1:Document)
      MATCH (d2:Document)
      WHERE d1.id < d2.id
      WITH d1, d2, 
           gds.similarity.cosine(d1.embedding, d2.embedding) AS similarity
      WHERE similarity > $threshold
      CREATE (d1)-[:SIMILAR_TO {score: similarity}]->(d2)
    `;

    await this.neo4jClient.executeQuery(docCypher, { threshold });

    // Create entity similarity relationships
    const entityCypher = `
      MATCH (e1:Entity)
      MATCH (e2:Entity)
      WHERE e1.id < e2.id
      WITH e1, e2,
           gds.similarity.cosine(e1.embedding, e2.embedding) AS similarity
      WHERE similarity > $threshold
      CREATE (e1)-[:RELATES_TO {similarity: similarity}]->(e2)
    `;

    await this.neo4jClient.executeQuery(entityCypher, { threshold });

    logInfo('Similarity relationships created');
  }

  /**
   * Create topic nodes and relationships
   */
  async createTopicNodes(): Promise<void> {
    logInfo('Creating topic nodes...');

    const topics = [
      { name: 'Installation', description: 'Installing and setting up IEAM' },
      { name: 'Edge Nodes', description: 'Managing edge nodes and devices' },
      { name: 'Services', description: 'Deploying and managing services' },
      { name: 'Policies', description: 'Deployment policies and patterns' },
      { name: 'Administration', description: 'System administration tasks' },
      { name: 'Troubleshooting', description: 'Debugging and problem resolution' },
    ];

    const queries = topics.map(topic => ({
      cypher: `
        CREATE (t:Topic {
          id: randomUUID(),
          name: $name,
          description: $description
        })
      `,
      parameters: topic,
    }));

    await this.neo4jClient.executeTransaction(queries);

    // Link entities to topics based on keywords
    const topicMappings = [
      { topic: 'Installation', keywords: ['install', 'setup', 'configure'] },
      { topic: 'Edge Nodes', keywords: ['edge node', 'device', 'agent'] },
      { topic: 'Services', keywords: ['service', 'workload', 'container'] },
      { topic: 'Policies', keywords: ['policy', 'pattern', 'deployment'] },
      { topic: 'Administration', keywords: ['admin', 'manage', 'hub'] },
      { topic: 'Troubleshooting', keywords: ['troubleshoot', 'debug', 'error'] },
    ];

    for (const mapping of topicMappings) {
      const cypher = `
        MATCH (t:Topic {name: $topicName})
        MATCH (e:Entity)
        WHERE any(keyword IN $keywords WHERE toLower(e.name) CONTAINS keyword)
        CREATE (e)-[:BELONGS_TO]->(t)
      `;

      await this.neo4jClient.executeQuery(cypher, {
        topicName: mapping.topic,
        keywords: mapping.keywords,
      });
    }

    logInfo('Topic nodes and relationships created');
  }
}

// Made with Bob
