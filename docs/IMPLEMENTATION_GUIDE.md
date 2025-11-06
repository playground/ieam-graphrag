# IEAM GraphRAG Implementation Guide

## Overview

This guide provides detailed steps to implement and deploy the IEAM GraphRAG system using Neo4j.

## Architecture Components

### 1. Data Flow

```
HTML Files → Parser → Entities/Sections → Embeddings → Neo4j Graph → GraphRAG Query → API Response
```

### 2. Core Components

- **HTML Parser**: Extracts content, sections, and metadata from HTML files
- **Embedding Service**: Generates vector embeddings (Ollama/OpenAI)
- **Neo4j Client**: Manages graph database operations
- **Graph Builder**: Constructs knowledge graph with nodes and relationships
- **GraphRAG Engine**: Processes queries using graph traversal and vector search
- **Express API**: REST endpoints for querying

## Step-by-Step Implementation

### Step 1: Environment Setup

1. **Install Dependencies**

```bash
cd ieam-graphrag
npm install
```

2. **Configure Environment**

Copy `.env.example` to `.env` and configure:

```env
# Neo4j Aura Configuration
NEO4J_URI=neo4j+s://xxxxx.databases.neo4j.io
NEO4J_USERNAME=neo4j
NEO4J_PASSWORD=your-password
NEO4J_DATABASE=neo4j

# Choose embedding provider
EMBEDDING_PROVIDER=ollama  # or openai

# Ollama settings (if using Ollama)
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_EMBEDDING_MODEL=nomic-embed-text
OLLAMA_LLM_MODEL=llama3.2:3b

# OpenAI settings (if using OpenAI)
OPENAI_API_KEY=sk-...
OPENAI_EMBEDDING_MODEL=text-embedding-3-small
OPENAI_LLM_MODEL=gpt-4

# Data paths
HTML_DOCS_PATH=./data/ieam-html
```

### Step 2: Prepare HTML Documentation

Your HTML files should be in `/Users/jeff/sandbox/vscode/mcp-servers/ieam-graphrag/data/ieam-html/`

The parser will:
- Extract titles, sections, and content
- Identify entities (edge nodes, agents, services, etc.)
- Generate metadata (word count, links, code blocks)

### Step 3: Set Up Neo4j

#### Option A: Neo4j Aura (Cloud)

1. Go to https://console.neo4j.io/
2. Create a new instance
3. Copy connection details to `.env`
4. Enable vector indexes (automatic in Aura)

#### Option B: Local Neo4j

```bash
# Using Docker
docker run \
    --name neo4j \
    -p 7474:7474 -p 7687:7687 \
    -e NEO4J_AUTH=neo4j/password \
    -e NEO4J_PLUGINS='["apoc", "graph-data-science"]' \
    neo4j:latest
```

### Step 4: Graph Schema

The system creates the following node types:

#### Document Node
```cypher
(:Document {
  id: string,
  title: string,
  url: string,
  content: string,
  embedding: float[],
  wordCount: int,
  createdAt: datetime
})
```

#### Section Node
```cypher
(:Section {
  id: string,
  title: string,
  content: string,
  level: int,
  order: int,
  embedding: float[]
})
```

#### Entity Node
```cypher
(:Entity {
  id: string,
  name: string,
  type: string,  // Concept, Component, Command, API, Configuration
  description: string,
  embedding: float[]
})
```

#### Topic Node
```cypher
(:Topic {
  id: string,
  name: string,
  description: string
})
```

### Step 5: Relationships

```cypher
// Document structure
(Document)-[:HAS_SECTION]->(Section)
(Section)-[:NEXT]->(Section)

// Entity relationships
(Section)-[:MENTIONS]->(Entity)
(Entity)-[:RELATES_TO {similarity: float}]->(Entity)
(Entity)-[:BELONGS_TO]->(Topic)

// Similarity relationships
(Document)-[:SIMILAR_TO {score: float}]->(Document)
(Section)-[:SIMILAR_TO {score: float}]->(Section)
```

### Step 6: Import Process

The import script performs these steps:

1. **Parse HTML Files**
   ```typescript
   const parser = new HtmlParser(config.paths.htmlDocs);
   const documents = await parser.parseAll();
   ```

2. **Generate Embeddings**
   ```typescript
   const embeddingProvider = createEmbeddingProvider();
   for (const doc of documents) {
     doc.embedding = await embeddingProvider.embedText(doc.content);
   }
   ```

3. **Create Graph Nodes**
   ```typescript
   const graphBuilder = new GraphBuilder(neo4jClient, embeddingProvider);
   await graphBuilder.createDocumentNodes(documents);
   await graphBuilder.createSectionNodes(documents);
   await graphBuilder.extractAndCreateEntities(documents);
   ```

4. **Create Relationships**
   ```typescript
   await graphBuilder.createStructuralRelationships();
   await graphBuilder.createSemanticRelationships();
   ```

5. **Create Vector Indexes**
   ```typescript
   await neo4jClient.createVectorIndex('Document', 'embedding', 768);
   await neo4jClient.createVectorIndex('Section', 'embedding', 768);
   await neo4jClient.createVectorIndex('Entity', 'embedding', 768);
   ```

### Step 7: Run Import

```bash
# Build the project
npm run build

# Run import
npm run import

# Or use TypeScript directly
npm run import:ts
```

Expected output:
```
✓ Configuration validated successfully
✓ Connected to Neo4j
✓ Embedding provider initialized: ollama
✓ Found 150 HTML files
✓ Parsed 150 documents
✓ Generated 150 document embeddings
✓ Created 150 document nodes
✓ Created 450 section nodes
✓ Extracted 320 entities
✓ Created structural relationships
✓ Created semantic relationships (similarity > 0.75)
✓ Created vector indexes
✓ Import completed successfully
```

### Step 8: GraphRAG Query Process

When a user queries "How to register an edge node in IEAM?":

1. **Query Embedding**
   ```typescript
   const queryEmbedding = await embeddingProvider.embedText(query);
   ```

2. **Vector Search**
   ```cypher
   CALL db.index.vector.queryNodes('document_embedding_vector_index', 5, $queryEmbedding)
   YIELD node, score
   RETURN node, score
   ```

3. **Graph Traversal**
   ```cypher
   MATCH (d:Document)-[:HAS_SECTION]->(s:Section)-[:MENTIONS]->(e:Entity)
   WHERE d.id IN $relevantDocIds
   RETURN d, s, e
   ```

4. **Context Aggregation**
   - Combine relevant documents
   - Include related entities
   - Add similar sections
   - Build context from graph paths

5. **Response Generation**
   ```typescript
   const context = buildContext(graphResults);
   const response = await llm.generate(query, context);
   ```

### Step 9: Start API Server

```bash
# Development mode
npm run dev

# Production mode
npm start
```

Server starts on `http://localhost:3000`

### Step 10: Query the API

#### Query Documentation

```bash
curl -X POST http://localhost:3000/api/query \
  -H "Content-Type: application/json" \
  -d '{
    "query": "How to register an edge node in IEAM?",
    "maxResults": 5,
    "includeGraph": true
  }'
```

Response:
```json
{
  "answer": "To register an edge node in IEAM, you need to...",
  "sources": [
    {
      "title": "Registering Edge Nodes",
      "url": "installing/edge_node_registration.html",
      "relevance": 0.95,
      "excerpt": "..."
    }
  ],
  "graph": {
    "nodes": [...],
    "relationships": [...]
  },
  "processingTime": 1250
}
```

#### Get Graph Statistics

```bash
curl http://localhost:3000/api/graph/stats
```

#### Search Entities

```bash
curl "http://localhost:3000/api/graph/search?q=edge+node&type=Entity"
```

## Advanced Features

### 1. Community Detection

Find related concept clusters:

```cypher
CALL gds.graph.project(
  'ieam-graph',
  ['Entity', 'Topic'],
  'RELATES_TO'
)

CALL gds.louvain.stream('ieam-graph')
YIELD nodeId, communityId
RETURN gds.util.asNode(nodeId).name AS entity, communityId
ORDER BY communityId
```

### 2. PageRank for Important Concepts

```cypher
CALL gds.pageRank.stream('ieam-graph')
YIELD nodeId, score
RETURN gds.util.asNode(nodeId).name AS entity, score
ORDER BY score DESC
LIMIT 20
```

### 3. Shortest Path Between Concepts

```cypher
MATCH path = shortestPath(
  (a:Entity {name: 'Edge Node'})-[*]-(b:Entity {name: 'Agent'})
)
RETURN path
```

### 4. Multi-Hop Reasoning

```cypher
MATCH (d:Document)-[:HAS_SECTION]->(s:Section)-[:MENTIONS]->(e1:Entity)
-[:RELATES_TO*1..3]->(e2:Entity)
WHERE d.id = $docId
RETURN DISTINCT e2.name, e2.type
```

## Performance Optimization

### 1. Batch Processing

Process documents in batches:

```typescript
const batchSize = 100;
for (let i = 0; i < documents.length; i += batchSize) {
  const batch = documents.slice(i, i + batchSize);
  await processBatch(batch);
}
```

### 2. Parallel Embedding Generation

```typescript
const embeddings = await Promise.all(
  texts.map(text => embeddingProvider.embedText(text))
);
```

### 3. Connection Pooling

Neo4j driver automatically manages connection pooling (configured to 50 connections).

### 4. Vector Index Optimization

```cypher
// Monitor index usage
SHOW INDEXES YIELD name, type, state, populationPercent
WHERE type = 'VECTOR'
```

### 5. Query Caching

Implement caching for frequent queries:

```typescript
const cache = new Map<string, QueryResult>();
const cacheKey = `${query}_${maxResults}`;

if (cache.has(cacheKey)) {
  return cache.get(cacheKey);
}
```

## Monitoring and Maintenance

### Check Graph Health

```bash
npm run stats
```

### Clear and Rebuild

```bash
npm run clean:graph
npm run import
```

### Monitor Neo4j

Access Neo4j Browser:
- Aura: https://console.neo4j.io/
- Local: http://localhost:7474

### Logs

Application logs are in `./logs/`:
- `app.log` - All logs
- `error.log` - Errors only

## Troubleshooting

### Issue: Connection to Neo4j fails

**Solution:**
```bash
# Test connection
npm run test:neo4j

# Check credentials in .env
# Verify Neo4j is running
# Check firewall settings
```

### Issue: Embedding generation is slow

**Solution:**
- Use OpenAI for faster embeddings
- Reduce batch size
- Use smaller embedding model
- Enable parallel processing

### Issue: Out of memory during import

**Solution:**
- Process in smaller batches
- Increase Node.js memory: `NODE_OPTIONS=--max-old-space-size=4096 npm run import`
- Use streaming for large files

### Issue: Vector search returns poor results

**Solution:**
- Adjust similarity threshold
- Increase number of results
- Check embedding quality
- Verify vector indexes are created

## Next Steps

1. **Customize Entity Extraction**: Modify `src/parsers/html-parser.ts` to extract domain-specific entities

2. **Add More Relationship Types**: Extend graph schema with custom relationships

3. **Implement Caching**: Add Redis for query caching

4. **Add Authentication**: Secure API endpoints

5. **Deploy to Production**: See `docs/DEPLOYMENT.md`

## Resources

- [Neo4j GraphRAG](https://neo4j.com/docs/graphrag/)
- [Neo4j Vector Search](https://neo4j.com/docs/cypher-manual/current/indexes-for-vector-search/)
- [LangChain Neo4j](https://python.langchain.com/docs/integrations/vectorstores/neo4jvector)
- [Ollama](https://ollama.ai/)
- [OpenAI Embeddings](https://platform.openai.com/docs/guides/embeddings)

## Support

For issues:
1. Check logs in `./logs/`
2. Run diagnostics: `npm run test:config`
3. Review Neo4j query logs
4. Check GitHub issues

---

**Implementation Status**: Ready for deployment after running `npm install` and configuring `.env`