import { Neo4jClient } from '../graph/neo4j-client';
import { EmbeddingProvider } from '../embeddings';
import { logInfo, logError } from '../utils/logger';

export interface QueryResult {
  answer: string;
  sources: Source[];
  graph?: GraphData;
  processingTime: number;
}

export interface Source {
  title: string;
  url: string;
  relevance: number;
  excerpt: string;
}

export interface GraphData {
  nodes: any[];
  relationships: any[];
}

/**
 * GraphRAG query processor
 */
export class QueryProcessor {
  private neo4jClient: Neo4jClient;
  private embeddingProvider: EmbeddingProvider;

  constructor(neo4jClient: Neo4jClient, embeddingProvider: EmbeddingProvider) {
    this.neo4jClient = neo4jClient;
    this.embeddingProvider = embeddingProvider;
  }

  /**
   * Process a user query
   */
  async processQuery(
    query: string,
    maxResults: number = 5,
    includeGraph: boolean = false
  ): Promise<QueryResult> {
    const startTime = Date.now();

    try {
      logInfo('Processing query', { query, maxResults });

      // Step 1: Generate query embedding
      const queryEmbedding = await this.embeddingProvider.embedText(query);

      // Step 2: Vector search for relevant documents
      const relevantDocs = await this.vectorSearchDocuments(
        queryEmbedding,
        maxResults
      );

      // Step 3: Expand context through graph traversal
      const context = await this.expandContext(relevantDocs);

      // Step 4: Build sources
      const sources = this.buildSources(relevantDocs);

      // Step 5: Generate answer
      const answer = await this.generateAnswer(query, context);

      // Step 6: Optionally include graph data
      let graph: GraphData | undefined;
      if (includeGraph) {
        graph = await this.getGraphData(relevantDocs);
      }

      const processingTime = Date.now() - startTime;

      logInfo('Query processed successfully', {
        query,
        processingTime,
        sourcesCount: sources.length,
      });

      return {
        answer,
        sources,
        graph,
        processingTime,
      };
    } catch (error) {
      logError('Failed to process query', error as Error, { query });
      throw error;
    }
  }

  /**
   * Vector search for relevant documents
   */
  private async vectorSearchDocuments(
    queryEmbedding: number[],
    limit: number
  ): Promise<any[]> {
    const results = await this.neo4jClient.vectorSearch(
      'Document',
      'embedding',
      queryEmbedding,
      limit
    );

    return results;
  }

  /**
   * Expand context through graph traversal
   */
  private async expandContext(relevantDocs: any[]): Promise<string> {
    const docIds = relevantDocs.map(doc => doc.node.id);

    // Get related sections and entities
    const cypher = `
      MATCH (d:Document)-[:HAS_SECTION]->(s:Section)
      WHERE d.id IN $docIds
      OPTIONAL MATCH (s)-[:MENTIONS]->(e:Entity)
      OPTIONAL MATCH (e)-[:RELATES_TO]-(re:Entity)
      OPTIONAL MATCH (e)-[:BELONGS_TO]->(t:Topic)
      RETURN d, s, e, collect(DISTINCT re) as relatedEntities, collect(DISTINCT t) as topics
      LIMIT 50
    `;

    const result = await this.neo4jClient.executeQuery(cypher, { docIds });

    // Build context from results
    const contextParts: string[] = [];

    result.records.forEach((record: any) => {
      const doc = record.get('d').properties;
      const section = record.get('s').properties;
      const entity = record.get('e')?.properties;

      contextParts.push(`Document: ${doc.title}`);
      contextParts.push(`Section: ${section.title}`);
      contextParts.push(`Content: ${section.content.substring(0, 500)}...`);

      if (entity) {
        contextParts.push(`Related Entity: ${entity.name} (${entity.type})`);
      }

      contextParts.push('---');
    });

    return contextParts.join('\n');
  }

  /**
   * Build sources from relevant documents
   */
  private buildSources(relevantDocs: any[]): Source[] {
    return relevantDocs.map(doc => ({
      title: doc.node.title,
      url: doc.node.url,
      relevance: doc.score,
      excerpt: doc.node.content.substring(0, 200) + '...',
    }));
  }

  /**
   * Generate answer using context
   */
  private async generateAnswer(_query: string, context: string): Promise<string> {
    // For now, return a formatted response based on context
    // In a full implementation, this would call an LLM

    const contextLines = context.split('\n').filter(line => line.trim());
    const relevantContent = contextLines
      .filter(line => line.startsWith('Content:'))
      .join('\n');

    if (!relevantContent) {
      return 'I could not find specific information to answer your question. Please try rephrasing or ask about a different topic.';
    }

    // Simple answer construction
    return `Based on the IEAM documentation:\n\n${relevantContent}\n\nFor more detailed information, please refer to the source documents listed below.`;
  }

  /**
   * Get graph data for visualization
   */
  private async getGraphData(relevantDocs: any[]): Promise<GraphData> {
    const docIds = relevantDocs.map(doc => doc.node.id);

    const cypher = `
      MATCH (d:Document)-[r:HAS_SECTION]->(s:Section)
      WHERE d.id IN $docIds
      OPTIONAL MATCH (s)-[m:MENTIONS]->(e:Entity)
      OPTIONAL MATCH (e)-[rel:RELATES_TO]-(re:Entity)
      RETURN d, r, s, m, e, rel, re
      LIMIT 100
    `;

    const result = await this.neo4jClient.executeQuery(cypher, { docIds });

    const nodes: any[] = [];
    const relationships: any[] = [];
    const nodeIds = new Set<string>();

    result.records.forEach((record: any) => {
      // Add document node
      const doc = record.get('d');
      if (doc && !nodeIds.has(doc.properties.id)) {
        nodes.push({
          id: doc.properties.id,
          label: 'Document',
          title: doc.properties.title,
        });
        nodeIds.add(doc.properties.id);
      }

      // Add section node
      const section = record.get('s');
      if (section && !nodeIds.has(section.properties.id)) {
        nodes.push({
          id: section.properties.id,
          label: 'Section',
          title: section.properties.title,
        });
        nodeIds.add(section.properties.id);
      }

      // Add entity node
      const entity = record.get('e');
      if (entity && !nodeIds.has(entity.properties.id)) {
        nodes.push({
          id: entity.properties.id,
          label: 'Entity',
          name: entity.properties.name,
          type: entity.properties.type,
        });
        nodeIds.add(entity.properties.id);
      }

      // Add relationships
      const hasSection = record.get('r');
      if (hasSection) {
        relationships.push({
          source: doc.properties.id,
          target: section.properties.id,
          type: 'HAS_SECTION',
        });
      }

      const mentions = record.get('m');
      if (mentions && entity) {
        relationships.push({
          source: section.properties.id,
          target: entity.properties.id,
          type: 'MENTIONS',
        });
      }
    });

    return { nodes, relationships };
  }

  /**
   * Search for entities
   */
  async searchEntities(searchTerm: string, limit: number = 10): Promise<any[]> {
    const cypher = `
      MATCH (e:Entity)
      WHERE toLower(e.name) CONTAINS toLower($searchTerm)
      RETURN e
      ORDER BY e.mentionCount DESC
      LIMIT toInteger($limit)
    `;

    const result = await this.neo4jClient.executeQuery(cypher, {
      searchTerm,
      limit: Math.floor(limit),
    });

    return result.records.map((record: any) => record.get('e').properties);
  }
}

// Made with Bob
