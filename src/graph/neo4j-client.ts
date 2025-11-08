import neo4j, { Driver, Session, Result } from 'neo4j-driver';
import { config } from '../config';
import { logInfo, logError } from '../utils/logger';

/**
 * Neo4j client for graph database operations
 */
export class Neo4jClient {
  private driver: Driver;
  private database: string;

  constructor() {
    const { uri, username, password, database } = config.neo4j;

    this.driver = neo4j.driver(
      uri,
      neo4j.auth.basic(username, password),
      {
        maxConnectionLifetime: 3 * 60 * 60 * 1000, // 3 hours
        maxConnectionPoolSize: 50,
        connectionAcquisitionTimeout: 2 * 60 * 1000, // 2 minutes
      }
    );

    this.database = database;
    logInfo('Neo4j client initialized', { uri, database });
  }

  /**
   * Get a new session
   */
  getSession(): Session {
    return this.driver.session({ database: this.database });
  }

  /**
   * Execute a Cypher query
   */
  async executeQuery(
    cypher: string,
    parameters: Record<string, any> = {}
  ): Promise<Result> {
    const session = this.getSession();
    try {
      const result = await session.run(cypher, parameters);
      return result;
    } finally {
      await session.close();
    }
  }

  /**
   * Execute multiple queries in a transaction
   */
  async executeTransaction(
    queries: Array<{ cypher: string; parameters?: Record<string, any> }>
  ): Promise<void> {
    const session = this.getSession();
    const tx = session.beginTransaction();

    try {
      for (const query of queries) {
        await tx.run(query.cypher, query.parameters || {});
      }
      await tx.commit();
    } catch (error) {
      await tx.rollback();
      throw error;
    } finally {
      await session.close();
    }
  }

  /**
   * Test connection to Neo4j
   */
  async testConnection(): Promise<boolean> {
    try {
      await this.driver.verifyConnectivity();
      logInfo('Successfully connected to Neo4j');
      return true;
    } catch (error) {
      logError('Failed to connect to Neo4j', error as Error);
      return false;
    }
  }

  /**
   * Create vector index for embeddings
   */
  async createVectorIndex(
    label: string,
    property: string,
    dimension: number
  ): Promise<void> {
    const indexName = `${label.toLowerCase()}_${property}_vector_index`;

    try {
      const cypher = `
        CREATE VECTOR INDEX ${indexName} IF NOT EXISTS
        FOR (n:${label})
        ON n.${property}
        OPTIONS {indexConfig: {
          \`vector.dimensions\`: ${dimension},
          \`vector.similarity_function\`: 'cosine'
        }}
      `;

      await this.executeQuery(cypher);
      logInfo(`Created vector index: ${indexName}`);
    } catch (error) {
      logError(`Failed to create vector index: ${indexName}`, error as Error);
      throw error;
    }
  }

  /**
   * Create constraints
   */
  async createConstraints(): Promise<void> {
    const constraints = [
      'CREATE CONSTRAINT document_id IF NOT EXISTS FOR (d:Document) REQUIRE d.id IS UNIQUE',
      'CREATE CONSTRAINT section_id IF NOT EXISTS FOR (s:Section) REQUIRE s.id IS UNIQUE',
      'CREATE CONSTRAINT entity_id IF NOT EXISTS FOR (e:Entity) REQUIRE e.id IS UNIQUE',
      'CREATE CONSTRAINT topic_name IF NOT EXISTS FOR (t:Topic) REQUIRE t.name IS UNIQUE',
    ];

    for (const constraint of constraints) {
      try {
        await this.executeQuery(constraint);
        logInfo(`Created constraint: ${constraint.split(' ')[2]}`);
      } catch (error) {
        // Constraint might already exist, log but don't throw
        logError(`Failed to create constraint`, error as Error);
      }
    }
  }

  /**
   * Get graph statistics
   */
  async getStatistics(): Promise<Record<string, any>> {
    const session = this.getSession();

    try {
      // Get node counts
      const nodeCountQuery = `
        MATCH (n)
        RETURN labels(n)[0] as label, count(n) as count
      `;
      const nodeResult = await session.run(nodeCountQuery);
      const nodeCounts: Record<string, number> = {};
      nodeResult.records.forEach(record => {
        const label = record.get('label');
        const count = record.get('count').toNumber();
        nodeCounts[label] = count;
      });

      // Get relationship counts
      const relCountQuery = `
        MATCH ()-[r]->()
        RETURN type(r) as type, count(r) as count
      `;
      const relResult = await session.run(relCountQuery);
      const relCounts: Record<string, number> = {};
      relResult.records.forEach(record => {
        const type = record.get('type');
        const count = record.get('count').toNumber();
        relCounts[type] = count;
      });

      return {
        nodes: nodeCounts,
        relationships: relCounts,
        totalNodes: Object.values(nodeCounts).reduce((a, b) => a + b, 0),
        totalRelationships: Object.values(relCounts).reduce((a, b) => a + b, 0),
      };
    } finally {
      await session.close();
    }
  }

  /**
   * Clear all data from the database
   */
  async clearDatabase(): Promise<void> {
    logInfo('Clearing database...');

    try {
      await this.executeQuery('MATCH (n) DETACH DELETE n');
      logInfo('Database cleared successfully');
    } catch (error) {
      logError('Failed to clear database', error as Error);
      throw error;
    }
  }

  /**
   * Close the driver connection
   */
  async close(): Promise<void> {
    await this.driver.close();
    logInfo('Neo4j connection closed');
  }

  /**
   * Vector similarity search with provider-specific embedding support
   *
   * CURRENT IMPLEMENTATION (Neo4j Aura limitation):
   * - Uses shared vector indexes on base labels (Document, Section, Topic)
   * - Index names use 'hcm' suffix (created first, work for all products)
   * - Filters results by source property to return only nodes from this product
   * - Requests 3x limit from index, then filters to get desired limit
   *
   * FUTURE IMPROVEMENT (when Neo4j supports multiple labels in vector indexes):
   * - Create separate indexes per product: document_embedding_ollama_ieam
   * - Use multi-label syntax: FOR (n:Document:IEAM) ON n.embedding_ollama
   * - Remove source filtering (index handles it automatically)
   * - More efficient: no over-fetching needed
   *
   * TODO: Update when upgrading to Neo4j version that supports:
   *   CREATE VECTOR INDEX name FOR (n:Label1:Label2) ON n.property
   *
   * @param label Node label (e.g., 'Document', 'Section')
   * @param property Embedding property name (e.g., 'embedding_ollama', 'embedding_openai')
   * @param queryVector Query embedding vector
   * @param limit Maximum number of results
   * @param provider Optional provider name for index naming (e.g., 'ollama', 'openai')
   */
  async vectorSearch(
    label: string,
    property: string,
    queryVector: number[],
    limit: number = 10,
    provider?: string
  ): Promise<any[]> {
    // Build index name: {label}_{property}_hcm
    // Note: We use 'hcm' suffix because those indexes were created first
    // and work for all products (Document, Section, Topic labels are shared)
    const indexName = `${label.toLowerCase()}_${property}_hcm`;

    // Filter by source property to return only nodes from this product
    // Request 3x limit to account for filtering (may return fewer if not enough matches)
    const expandedLimit = Math.floor(limit * 3);
    
    const cypher = `
      CALL db.index.vector.queryNodes($indexName, $expandedLimit, $queryVector)
      YIELD node, score
      WHERE node.source = $source
      RETURN node, score
      ORDER BY score DESC
      LIMIT $limit
    `;

    logInfo('Vector search', {
      indexName,
      label,
      source: config.source,
      dimension: queryVector.length,
      limit,
      expandedLimit
    });

    const result = await this.executeQuery(cypher, {
      indexName,
      limit: neo4j.int(Math.floor(limit)),
      expandedLimit: neo4j.int(expandedLimit),
      queryVector,
      source: config.source,
    });

    return result.records.map(record => ({
      node: record.get('node').properties,
      score: record.get('score'),
    }));
  }
}

/**
 * Create and export a singleton instance
 */
let clientInstance: Neo4jClient | null = null;

export function getNeo4jClient(): Neo4jClient {
  if (!clientInstance) {
    clientInstance = new Neo4jClient();
  }
  return clientInstance;
}

export async function closeNeo4jClient(): Promise<void> {
  if (clientInstance) {
    await clientInstance.close();
    clientInstance = null;
  }
}

// Made with Bob
