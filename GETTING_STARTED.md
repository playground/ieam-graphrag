# Getting Started with IEAM GraphRAG

## What You Have

A complete Neo4j GraphRAG implementation for IEAM documentation with:

✅ **Project Structure** - Fully organized TypeScript codebase
✅ **Configuration** - Environment-based config management  
✅ **HTML Parser** - Extracts content, sections, and entities
✅ **Embedding Providers** - Ollama (local) and OpenAI (cloud) support
✅ **Neo4j Integration** - Graph database client with vector search
✅ **Documentation** - Comprehensive guides and examples

## What's Remaining

The following components need to be implemented (skeleton code provided):

### 1. Graph Builder (`src/graph/graph-builder.ts`)
Creates nodes and relationships in Neo4j from parsed documents.

**Key Functions:**
- `createDocumentNodes()` - Create Document nodes with embeddings
- `createSectionNodes()` - Create Section nodes
- `extractAndCreateEntities()` - Extract and create Entity nodes
- `createStructuralRelationships()` - Link documents to sections
- `createSemanticRelationships()` - Create similarity connections

### 2. GraphRAG Query Processor (`src/graphrag/query-processor.ts`)
Processes user queries using graph traversal and vector search.

**Key Functions:**
- `processQuery()` - Main query processing pipeline
- `vectorSearch()` - Find relevant nodes using embeddings
- `expandContext()` - Traverse graph for related information
- `generateResponse()` - Create answer using LLM

### 3. Express API Server (`src/api/server.ts`)
REST API for querying the system.

**Endpoints:**
- `POST /api/query` - Query documentation
- `GET /api/graph/stats` - Graph statistics
- `GET /api/graph/search` - Search entities
- `GET /api/health` - Health check

### 4. Import Script (`src/scripts/import-docs.ts`)
Orchestrates the full import process.

**Steps:**
1. Parse HTML files
2. Generate embeddings
3. Create graph nodes
4. Create relationships
5. Create vector indexes

### 5. Main Entry Point (`src/index.ts`)
Application entry point that starts the API server.

## Quick Implementation Path

### Option 1: Use Existing IEAM-RAG as Reference

You already have a working RAG system in `/Users/jeff/sandbox/vscode/mcp-servers/IEAM-RAG/`. 

**Copy and adapt these modules:**

```bash
# From IEAM-RAG, adapt these patterns:
# - src/modules/embedding/index.ts → Already done in ieam-graphrag
# - src/modules/query/index.ts → Adapt for GraphRAG
# - src/index.ts → Adapt for Neo4j instead of ChromaDB
```

### Option 2: Implement Step-by-Step

Follow the implementation guide in `docs/IMPLEMENTATION_GUIDE.md`:

1. **Install dependencies** (5 min)
   ```bash
   cd ieam-graphrag
   npm install
   ```

2. **Configure environment** (5 min)
   ```bash
   cp .env.example .env
   # Edit .env with your Neo4j and embedding provider credentials
   ```

3. **Implement Graph Builder** (2-3 hours)
   - Create document nodes with embeddings
   - Create section and entity nodes
   - Establish relationships
   - See `docs/IMPLEMENTATION_GUIDE.md` for Cypher queries

4. **Implement Query Processor** (2-3 hours)
   - Vector search using Neo4j indexes
   - Graph traversal for context
   - LLM integration for responses

5. **Implement API Server** (1-2 hours)
   - Express routes
   - Request validation
   - Error handling

6. **Create Import Script** (1 hour)
   - Orchestrate the pipeline
   - Progress logging
   - Error recovery

7. **Test and Deploy** (1-2 hours)
   - Run import
   - Test queries
   - Monitor performance

**Total Time: 8-12 hours of development**

## Key Differences from IEAM-RAG

| Feature | IEAM-RAG (ChromaDB) | IEAM-GraphRAG (Neo4j) |
|---------|---------------------|------------------------|
| Storage | Vector database | Knowledge graph + vectors |
| Relationships | Implicit (similarity) | Explicit (typed edges) |
| Context | Vector similarity only | Graph traversal + similarity |
| Queries | Semantic search | Multi-hop reasoning |
| Scalability | Good for vectors | Better for complex queries |
| Setup | Simpler | More complex |

## Implementation Templates

### Graph Builder Template

```typescript
// src/graph/graph-builder.ts
export class GraphBuilder {
  async createDocumentNodes(documents: ParsedDocument[]) {
    for (const doc of documents) {
      const cypher = `
        CREATE (d:Document {
          id: $id,
          title: $title,
          url: $url,
          content: $content,
          embedding: $embedding,
          createdAt: datetime()
        })
      `;
      await this.neo4jClient.executeQuery(cypher, {
        id: doc.id,
        title: doc.title,
        url: doc.url,
        content: doc.content,
        embedding: doc.embedding
      });
    }
  }
}
```

### Query Processor Template

```typescript
// src/graphrag/query-processor.ts
export class QueryProcessor {
  async processQuery(query: string) {
    // 1. Generate query embedding
    const queryEmbedding = await this.embeddingProvider.embedText(query);
    
    // 2. Vector search
    const results = await this.neo4jClient.vectorSearch(
      'Document', 'embedding', queryEmbedding, 5
    );
    
    // 3. Expand context via graph
    const context = await this.expandContext(results);
    
    // 4. Generate response
    return await this.generateResponse(query, context);
  }
}
```

### API Server Template

```typescript
// src/api/server.ts
const app = express();

app.post('/api/query', async (req, res) => {
  const { query } = req.body;
  const result = await queryProcessor.processQuery(query);
  res.json(result);
});

app.listen(3000, () => {
  console.log('Server running on port 3000');
});
```

## Neo4j Cypher Query Examples

### Create Document with Embedding
```cypher
CREATE (d:Document {
  id: $id,
  title: $title,
  content: $content,
  embedding: $embedding
})
```

### Vector Similarity Search
```cypher
CALL db.index.vector.queryNodes(
  'document_embedding_vector_index',
  5,
  $queryEmbedding
)
YIELD node, score
RETURN node, score
```

### Graph Traversal for Context
```cypher
MATCH (d:Document)-[:HAS_SECTION]->(s:Section)-[:MENTIONS]->(e:Entity)
WHERE d.id IN $relevantDocIds
RETURN d, s, e
```

### Find Related Entities
```cypher
MATCH (e1:Entity)-[:RELATES_TO]-(e2:Entity)
WHERE e1.name = $entityName
RETURN e2.name, e2.type
```

## Testing Your Implementation

### 1. Test Neo4j Connection
```bash
npm run test:neo4j
```

### 2. Test Embedding Provider
```bash
# For Ollama
curl http://localhost:11434/api/tags

# For OpenAI
npm run test:config
```

### 3. Test HTML Parser
```typescript
const parser = new HtmlParser('./data/ieam-html');
const docs = await parser.parseAll();
console.log(`Parsed ${docs.length} documents`);
```

### 4. Test Import
```bash
npm run import
```

### 5. Test Query
```bash
curl -X POST http://localhost:3000/api/query \
  -H "Content-Type: application/json" \
  -d '{"query": "How to register an edge node?"}'
```

## Resources

### Documentation
- `README.md` - Project overview
- `docs/QUICK_START.md` - Quick start guide
- `docs/IMPLEMENTATION_GUIDE.md` - Detailed implementation
- `docs/API.md` - API documentation (to be created)

### Code References
- `src/config/` - Configuration examples
- `src/parsers/` - HTML parsing implementation
- `src/embeddings/` - Embedding providers
- `src/graph/` - Neo4j client
- `src/utils/` - Helper functions

### External Resources
- [Neo4j GraphRAG](https://neo4j.com/docs/graphrag/)
- [Neo4j Vector Search](https://neo4j.com/docs/cypher-manual/current/indexes-for-vector-search/)
- [Ollama](https://ollama.ai/)
- [OpenAI Embeddings](https://platform.openai.com/docs/guides/embeddings)

## Next Steps

1. **Review the documentation**
   - Read `docs/QUICK_START.md`
   - Study `docs/IMPLEMENTATION_GUIDE.md`

2. **Set up your environment**
   - Create Neo4j Aura instance
   - Install Ollama or get OpenAI API key
   - Configure `.env` file

3. **Install dependencies**
   ```bash
   npm install
   ```

4. **Implement remaining components**
   - Start with Graph Builder
   - Then Query Processor
   - Then API Server
   - Finally Import Script

5. **Test incrementally**
   - Test each component as you build
   - Use the provided test scripts
   - Check logs for errors

6. **Run the import**
   ```bash
   npm run import
   ```

7. **Start the server**
   ```bash
   npm run dev
   ```

8. **Query your documentation**
   ```bash
   curl -X POST http://localhost:3000/api/query \
     -H "Content-Type: application/json" \
     -d '{"query": "How to register an edge node in IEAM?"}'
   ```

## Support

If you need help:

1. **Check the logs**: `logs/app.log` and `logs/error.log`
2. **Review documentation**: All guides in `docs/` folder
3. **Test components**: Use provided test scripts
4. **Neo4j Browser**: Explore your graph visually
5. **Reference IEAM-RAG**: Similar patterns in existing project

## Estimated Timeline

- **Setup**: 30 minutes
- **Graph Builder**: 2-3 hours
- **Query Processor**: 2-3 hours  
- **API Server**: 1-2 hours
- **Import Script**: 1 hour
- **Testing & Debugging**: 2-3 hours

**Total: 8-12 hours** for a working implementation

---

## Summary

You have a **complete project structure** with:
- ✅ Configuration management
- ✅ HTML parser
- ✅ Embedding providers (Ollama & OpenAI)
- ✅ Neo4j client
- ✅ Utilities and helpers
- ✅ Comprehensive documentation

**What's needed:**
- Graph Builder implementation
- Query Processor implementation
- API Server implementation
- Import Script implementation

**Follow the guides in `docs/` to complete the implementation!**

Good luck! 🚀