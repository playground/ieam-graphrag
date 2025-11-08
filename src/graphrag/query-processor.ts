import { Neo4jClient } from '../graph/neo4j-client';
import { EmbeddingProvider } from '../embeddings';
import { config } from '../config';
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
  private sourceLabel: string;

  constructor(neo4jClient: Neo4jClient, embeddingProvider: EmbeddingProvider) {
    this.neo4jClient = neo4jClient;
    this.embeddingProvider = embeddingProvider;
    this.sourceLabel = config.source.toUpperCase(); // "IEAM"
  }

  /**
   * Process a user query
   * @param query User query string
   * @param maxResults Maximum number of results
   * @param includeGraph Whether to include graph data
   * @param customEmbeddingProvider Optional custom embedding provider (for user-provided keys)
   */
  async processQuery(
    query: string,
    maxResults: number = 5,
    includeGraph: boolean = false,
    customEmbeddingProvider?: EmbeddingProvider
  ): Promise<QueryResult> {
    const startTime = Date.now();

    try {
      logInfo('Processing query', { query, maxResults });

      // Use custom embedding provider if provided, otherwise use default
      const embeddingProvider = customEmbeddingProvider || this.embeddingProvider;

      // Determine provider type for embedding property selection
      const providerType = this.getProviderType(embeddingProvider);
      logInfo('Provider type detected', { providerType });

      // Step 1: Generate query embedding
      const queryEmbedding = await embeddingProvider.embedText(query);
      logInfo('Query embedding generated', { dimension: queryEmbedding.length });

      // Step 2: Vector search for relevant documents
      const relevantDocs = await this.vectorSearchDocuments(
        queryEmbedding,
        maxResults,
        providerType
      );
      logInfo('Vector search completed', {
        docsFound: relevantDocs.length,
        topScore: relevantDocs[0]?.score
      });

      // Step 3: Expand context through graph traversal
      const context = await this.expandContext(relevantDocs);
      logInfo('Context expanded', { contextLength: context.length });

      // Step 4: Build sources
      const sources = this.buildSources(relevantDocs);
      logInfo('Sources built', { sourcesCount: sources.length });

      // Step 5: Generate answer
      const answer = await this.generateAnswer(query, context);
      logInfo('Answer generated', { answerLength: answer.length });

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
        providerType,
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
   * Determine provider type from embedding provider instance
   */
  private getProviderType(provider: EmbeddingProvider): 'ollama' | 'openai' {
    // Check constructor name or config
    const constructorName = provider.constructor.name.toLowerCase();
    
    if (constructorName.includes('ollama')) {
      return 'ollama';
    } else if (constructorName.includes('openai')) {
      return 'openai';
    }
    
    // Fallback to config
    return config.embedding.provider as 'ollama' | 'openai';
  }

  /**
   * Vector search for relevant documents using provider-specific embeddings
   */
  private async vectorSearchDocuments(
    queryEmbedding: number[],
    limit: number,
    providerType: 'ollama' | 'openai'
  ): Promise<any[]> {
    // Use provider-specific embedding property
    const embeddingProperty = `embedding_${providerType}`;
    
    // Ensure limit is an integer
    const intLimit = Math.floor(limit);
    
    logInfo('Vector search', {
      embeddingProperty,
      dimension: queryEmbedding.length,
      providerType,
      limit: intLimit
    });

    // Don't pass provider parameter - the property name already includes it
    const results = await this.neo4jClient.vectorSearch(
      'Document',
      embeddingProperty,
      queryEmbedding,
      intLimit
    );

    // Log what we got back
    logInfo('Vector search raw results', {
      resultsCount: results.length,
      firstResult: results[0] ? {
        hasNode: !!results[0].node,
        nodeId: results[0].node?.id,
        nodeKeys: results[0].node ? Object.keys(results[0].node) : []
      } : null
    });

    // Filter out results without valid IDs
    const validResults = results.filter(r => r.node && r.node.id);
    logInfo('Filtered to valid results', {
      originalCount: results.length,
      validCount: validResults.length
    });

    return validResults;
  }

  /**
   * Expand context through graph traversal
   */
  private async expandContext(relevantDocs: any[]): Promise<string> {
    if (relevantDocs.length === 0) {
      logInfo('No relevant documents found for context expansion');
      return '';
    }

    const docIds = relevantDocs.map(doc => doc.node.id);
    logInfo('Expanding context for documents', { docIds });

    // Simplified query - just get documents and sections with IEAM label
    const cypher = `
      MATCH (d:Document:${this.sourceLabel})
      WHERE d.id IN $docIds
      MATCH (d)-[:HAS_SECTION]->(s:Section:${this.sourceLabel})
      RETURN d, s
      LIMIT 50
    `;

    const result = await this.neo4jClient.executeQuery(cypher, { docIds });
    logInfo('Context query returned', { recordCount: result.records.length });

    // Build context from results
    const contextParts: string[] = [];

    result.records.forEach((record: any) => {
      const doc = record.get('d').properties;
      const section = record.get('s').properties;

      contextParts.push(`Document: ${doc.title || 'Untitled'}`);
      contextParts.push(`Section: ${section.title || 'Untitled Section'}`);
      
      if (section.content) {
        const contentPreview = section.content.substring(0, 500);
        contextParts.push(`Content: ${contentPreview}...`);
      }

      contextParts.push('---');
    });

    logInfo('Context parts built', { partsCount: contextParts.length });
    return contextParts.join('\n');
  }

  /**
   * Build sources from relevant documents
   */
  private buildSources(relevantDocs: any[]): Source[] {
    return relevantDocs.map(doc => ({
      title: doc.node.title || 'Untitled',
      url: doc.node.url || '',
      relevance: doc.score || 0,
      excerpt: doc.node.content ? doc.node.content.substring(0, 200) + '...' : 'No content available',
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
    return `Based on the ${config.source.toUpperCase()} documentation:\n\n${relevantContent}\n\nFor more detailed information, please refer to the source documents listed below.`;
  }

  /**
   * Get graph data for visualization
   */
  private async getGraphData(relevantDocs: any[]): Promise<GraphData> {
    const docIds = relevantDocs.map(doc => doc.node.id);

    const cypher = `
      MATCH (d:${this.sourceLabel})-[r:HAS_SECTION]->(s:${this.sourceLabel})
      WHERE d:Document AND s:Section AND d.id IN $docIds
      OPTIONAL MATCH (s)-[m:MENTIONS]->(e:${this.sourceLabel})
      WHERE e:Entity
      OPTIONAL MATCH (e)-[rel:RELATES_TO]-(re:${this.sourceLabel})
      WHERE re:Entity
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
      MATCH (e:${this.sourceLabel})
      WHERE e:Entity AND toLower(e.name) CONTAINS toLower($searchTerm)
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
