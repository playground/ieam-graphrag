import { Neo4jClient } from './neo4j-client';
import { EmbeddingProvider } from '../embeddings/base';
import { OllamaEmbeddingProvider } from '../embeddings/ollama';
import { OpenAIEmbeddingProvider } from '../embeddings/openai';
import { ParsedDocument } from '../parsers/html-parser';
import { config } from '../config';

export interface Entity {
  text: string;
  type: string;
  context: string;
}

export interface GraphNode {
  id: string;
  labels: string[];
  properties: Record<string, any>;
}

export interface GraphRelationship {
  type: string;
  fromId: string;
  toId: string;
  properties?: Record<string, any>;
}

/**
 * Builds knowledge graph from parsed IEAM documents
 * Uses :IEAM label to distinguish from other products
 */
export class GraphBuilder {
  private neo4jClient: Neo4jClient;
  private embeddingProvider: EmbeddingProvider;
  private ollamaProvider?: OllamaEmbeddingProvider;
  private openaiProvider?: OpenAIEmbeddingProvider;
  private sourceLabel: string;

  constructor(neo4jClient: Neo4jClient, embeddingProvider: EmbeddingProvider) {
    this.neo4jClient = neo4jClient;
    this.embeddingProvider = embeddingProvider;
    this.sourceLabel = config.source.toUpperCase(); // "IEAM"
    
    // Initialize both providers for dual-embedding support
    if (config.embedding.ollama) {
      this.ollamaProvider = new OllamaEmbeddingProvider(
        config.embedding.ollama.baseUrl,
        config.embedding.ollama.embeddingModel
      );
    }
    if (config.embedding.openai) {
      this.openaiProvider = new OpenAIEmbeddingProvider(
        config.embedding.openai.apiKey,
        config.embedding.openai.embeddingModel
      );
    }
  }

  /**
   * Build complete graph from documents
   */
  async buildGraph(documents: ParsedDocument[]): Promise<void> {
    console.log(`\n=== Building Graph for ${documents.length} IEAM Documents ===`);

    for (let i = 0; i < documents.length; i++) {
      const doc = documents[i];
      console.log(`\n[${i + 1}/${documents.length}] Processing: ${doc.title}`);

      try {
        // Create document node
        await this.createDocumentNode(doc);

        // Create section nodes and relationships
        await this.createSectionNodes(doc);

        // Extract and create entity nodes
        await this.createEntityNodes(doc);

        // Create topic nodes from content analysis
        await this.createTopicNodes(doc);

        console.log(`✓ Completed: ${doc.title}`);
      } catch (error) {
        console.error(`✗ Failed to process ${doc.title}:`, error);
        throw error;
      }
    }

    // Create similarity relationships between documents
    await this.createSimilarityRelationships();

    console.log('\n✓ Graph building completed');
  }

  /**
   * Create document node with dual embeddings
   */
  private async createDocumentNode(doc: ParsedDocument): Promise<void> {
    console.log('  Creating document node...');

    const text = `${doc.title}\n\n${doc.content.substring(0, 2000)}`;
    
    // Generate embeddings from both providers
    const embeddings: any = {};
    
    if (this.ollamaProvider) {
      console.log('    Generating Ollama embedding (768d)...');
      embeddings.embedding_ollama = await this.ollamaProvider.embedText(text);
    }
    
    if (this.openaiProvider) {
      console.log('    Generating OpenAI embedding (1536d)...');
      embeddings.embedding_openai = await this.openaiProvider.embedText(text);
    }

    // Build SET clause dynamically based on available embeddings
    const setClause = `
      d.title = $title,
      d.content = $content,
      d.url = $url,
      d.source = $source,
      d.pageCount = $pageCount,
      d.createdAt = datetime(),
      d.updatedAt = datetime()
      ${embeddings.embedding_ollama ? ', d.embedding_ollama = $embedding_ollama' : ''}
      ${embeddings.embedding_openai ? ', d.embedding_openai = $embedding_openai' : ''}
    `;

    const query = `
      MERGE (d:Document:${this.sourceLabel} {id: $id})
      SET ${setClause}
      RETURN d
    `;

    await this.neo4jClient.executeQuery(query, {
      id: doc.id,
      title: doc.title,
      content: doc.content.substring(0, 10000), // Limit content size
      url: doc.url,
      source: config.source,
      pageCount: 0, // HTML documents don't have pages
      ...embeddings,
    });

    console.log('  ✓ Document node created with dual embeddings');
  }

  /**
   * Create section nodes with dual embeddings and link to document
   */
  private async createSectionNodes(doc: ParsedDocument): Promise<void> {
    console.log(`  Creating ${doc.sections.length} section nodes...`);

    for (const section of doc.sections) {
      const text = `${section.title}\n\n${section.content}`;
      
      // Generate embeddings from both providers
      const embeddings: any = {};
      
      if (this.ollamaProvider) {
        embeddings.embedding_ollama = await this.ollamaProvider.embedText(text);
      }
      
      if (this.openaiProvider) {
        embeddings.embedding_openai = await this.openaiProvider.embedText(text);
      }

      // Build SET clause dynamically
      const setClause = `
        s.title = $title,
        s.content = $content,
        s.level = $level,
        s.order = $order,
        s.source = $source,
        s.updatedAt = datetime()
        ${embeddings.embedding_ollama ? ', s.embedding_ollama = $embedding_ollama' : ''}
        ${embeddings.embedding_openai ? ', s.embedding_openai = $embedding_openai' : ''}
      `;

      const query = `
        MATCH (d:Document:${this.sourceLabel} {id: $docId})
        MERGE (s:Section:${this.sourceLabel} {id: $id})
        SET ${setClause}
        MERGE (d)-[:HAS_SECTION {order: $order}]->(s)
        RETURN s
      `;

      await this.neo4jClient.executeQuery(query, {
        docId: doc.id,
        id: section.id,
        title: section.title,
        content: section.content.substring(0, 5000),
        level: section.level,
        order: section.order,
        source: config.source,
        ...embeddings,
      });
    }

    console.log('  ✓ Section nodes created with dual embeddings');
  }

  /**
   * Extract and create entity nodes
   */
  private async createEntityNodes(doc: ParsedDocument): Promise<void> {
    console.log('  Extracting entities...');

    const entities = this.extractEntities(doc.content);
    console.log(`  Found ${entities.length} unique entities`);

    const batchSize = 50;
    for (let i = 0; i < entities.length; i += batchSize) {
      const batch = entities.slice(i, i + batchSize);

      for (const entity of batch) {
        const query = `
          MATCH (d:Document:${this.sourceLabel} {id: $docId})
          MERGE (e:Entity:${this.sourceLabel} {text: $text, type: $type, source: $source})
          SET e.updatedAt = datetime()
          MERGE (d)-[r:MENTIONS]->(e)
          ON CREATE SET r.count = 1, r.context = $context
          ON MATCH SET r.count = r.count + 1
          RETURN e
        `;

        await this.neo4jClient.executeQuery(query, {
          docId: doc.id,
          text: entity.text,
          type: entity.type,
          source: config.source,
          context: entity.context,
        });
      }
    }

    console.log('  ✓ Entity nodes created');
  }

  /**
   * Create topic nodes with dual embeddings from content analysis
   */
  private async createTopicNodes(doc: ParsedDocument): Promise<void> {
    console.log('  Creating topic nodes...');

    const topics = this.extractTopics(doc.content);
    console.log(`  Found ${topics.length} topics`);

    for (const topic of topics) {
      // Generate embeddings from both providers
      const embeddings: any = {};
      
      if (this.ollamaProvider) {
        embeddings.embedding_ollama = await this.ollamaProvider.embedText(topic);
      }
      
      if (this.openaiProvider) {
        embeddings.embedding_openai = await this.openaiProvider.embedText(topic);
      }

      // Build SET clause dynamically
      const setClause = `
        t.source = $source,
        t.updatedAt = datetime()
        ${embeddings.embedding_ollama ? ', t.embedding_ollama = $embedding_ollama' : ''}
        ${embeddings.embedding_openai ? ', t.embedding_openai = $embedding_openai' : ''}
      `;

      const query = `
        MATCH (d:Document:${this.sourceLabel} {id: $docId})
        MERGE (t:Topic:${this.sourceLabel} {name: $name, source: $source})
        SET ${setClause}
        MERGE (d)-[:COVERS]->(t)
        RETURN t
      `;

      await this.neo4jClient.executeQuery(query, {
        docId: doc.id,
        name: topic,
        source: config.source,
        ...embeddings,
      });
    }

    console.log('  ✓ Topic nodes created with dual embeddings');
  }

  /**
   * Create similarity relationships between documents using available embeddings
   */
  private async createSimilarityRelationships(): Promise<void> {
    console.log('\nCreating similarity relationships...');

    // Determine which embedding property to use based on what's available
    const embeddingProperty = this.ollamaProvider ? 'embedding_ollama' : 'embedding_openai';

    const query = `
      MATCH (d1:Document:${this.sourceLabel})
      MATCH (d2:Document:${this.sourceLabel})
      WHERE d1.id < d2.id
        AND d1.${embeddingProperty} IS NOT NULL
        AND d2.${embeddingProperty} IS NOT NULL
      WITH d1, d2,
           gds.similarity.cosine(d1.${embeddingProperty}, d2.${embeddingProperty}) AS similarity
      WHERE similarity > $threshold
      MERGE (d1)-[r:SIMILAR_TO]-(d2)
      SET r.score = similarity
      RETURN count(r) as relationshipCount
    `;

    const result = await this.neo4jClient.executeQuery(query, {
      threshold: config.graph.similarityThreshold,
    });

    const count = result.records[0]?.get('relationshipCount') || 0;
    console.log(`✓ Created ${count} similarity relationships using ${embeddingProperty}`);
  }

  /**
   * Extract entities from text using patterns
   */
  private extractEntities(text: string): Entity[] {
    const patterns = [
      { regex: /\b(?:service\s+)?mesh(?:es)?\b/gi, type: 'Concept' },
      { regex: /\b(?:kubernetes|k8s)\s+cluster(?:s)?\b/gi, type: 'Component' },
      { regex: /\bfederation\b/gi, type: 'Concept' },
      { regex: /\b(?:ingress|egress)\s+gateway(?:s)?\b/gi, type: 'Component' },
      { regex: /\b(?:control\s+plane|data\s+plane)\b/gi, type: 'Component' },
      { regex: /\b(?:istio|envoy)\b/gi, type: 'Technology' },
      { regex: /\bmulti-?cloud\b/gi, type: 'Concept' },
      { regex: /\bhybrid\s+cloud\b/gi, type: 'Concept' },
      { regex: /\bservice\s+discovery\b/gi, type: 'Concept' },
      { regex: /\bload\s+balanc(?:ing|er)\b/gi, type: 'Concept' },
      { regex: /\bmTLS\b/gi, type: 'Security' },
      { regex: /\bcertificat(?:e|es)\b/gi, type: 'Security' },
      { regex: /\bnamespace(?:s)?\b/gi, type: 'Component' },
      { regex: /\bworkload(?:s)?\b/gi, type: 'Component' },
      { regex: /\bvirtual\s+service(?:s)?\b/gi, type: 'Component' },
      { regex: /\bdestination\s+rule(?:s)?\b/gi, type: 'Component' },
    ];

    const entities: Entity[] = [];
    const seen = new Set<string>();

    for (const pattern of patterns) {
      const matches = text.matchAll(pattern.regex);

      for (const match of matches) {
        const entityText = match[0].toLowerCase();
        const key = `${entityText}:${pattern.type}`;

        if (!seen.has(key)) {
          seen.add(key);

          // Get context
          const startIdx = Math.max(0, match.index! - 50);
          const endIdx = Math.min(text.length, match.index! + match[0].length + 50);
          const context = text.substring(startIdx, endIdx).replace(/\s+/g, ' ').trim();

          entities.push({
            text: entityText,
            type: pattern.type,
            context,
          });
        }
      }
    }

    return entities;
  }

  /**
   * Extract topics from text
   */
  private extractTopics(text: string): string[] {
    const topics = new Set<string>();

    // IEAM-specific topic patterns
    const topicPatterns = [
      'Service Mesh',
      'Multi-Cloud',
      'Hybrid Cloud',
      'Federation',
      'Gateway',
      'Security',
      'Observability',
      'Traffic Management',
      'Service Discovery',
      'Load Balancing',
      'mTLS',
      'Certificate Management',
      'Kubernetes',
      'Istio',
      'Control Plane',
      'Data Plane',
    ];

    for (const topic of topicPatterns) {
      const regex = new RegExp(topic, 'gi');
      if (regex.test(text)) {
        topics.add(topic);
      }
    }

    return Array.from(topics);
  }

  /**
   * Get graph statistics
   */
  async getGraphStats(): Promise<Record<string, number>> {
    const query = `
      MATCH (d:Document:${this.sourceLabel}) WITH count(d) as docCount
      MATCH (s:Section:${this.sourceLabel}) WITH docCount, count(s) as sectionCount
      MATCH (e:Entity:${this.sourceLabel}) WITH docCount, sectionCount, count(e) as entityCount
      MATCH (t:Topic:${this.sourceLabel}) WITH docCount, sectionCount, entityCount, count(t) as topicCount
      MATCH ()-[r]->() WHERE any(label IN labels(startNode(r)) WHERE label = '${this.sourceLabel}')
      RETURN docCount, sectionCount, entityCount, topicCount, count(r) as relationshipCount
    `;

    const result = await this.neo4jClient.executeQuery(query, {});
    const record = result.records[0];

    return {
      documents: record?.get('docCount')?.toNumber() || 0,
      sections: record?.get('sectionCount')?.toNumber() || 0,
      entities: record?.get('entityCount')?.toNumber() || 0,
      topics: record?.get('topicCount')?.toNumber() || 0,
      relationships: record?.get('relationshipCount')?.toNumber() || 0,
    };
  }
}

// Made with Bob
