# IEAM GraphRAG - Quick Start Guide

## Prerequisites

1. **Neo4j Aura Account** (or local Neo4j instance)
   - Sign up at https://console.neo4j.io/
   - Create a new instance
   - Note your connection URI, username, and password

2. **Embedding Provider** (choose one):
   - **Ollama** (local, free): Install from https://ollama.ai/
   - **OpenAI** (cloud, paid): Get API key from https://platform.openai.com/

3. **Node.js** >= 18.x

## Installation (5 minutes)

```bash
# Navigate to project
cd /Users/jeff/sandbox/vscode/mcp-servers/ieam-graphrag

# Install dependencies
npm install

# Copy environment template
cp .env.example .env

# Edit .env with your credentials
nano .env
```

## Configuration

Edit `.env` file:

```env
# Neo4j Aura (from your Neo4j console)
NEO4J_URI=neo4j+s://xxxxx.databases.neo4j.io
NEO4J_USERNAME=neo4j
NEO4J_PASSWORD=your-password-here

# Choose: ollama or openai
EMBEDDING_PROVIDER=ollama

# If using Ollama (local)
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_EMBEDDING_MODEL=nomic-embed-text
OLLAMA_LLM_MODEL=llama3.2:3b

# If using OpenAI (cloud)
# OPENAI_API_KEY=sk-your-key-here
# OPENAI_EMBEDDING_MODEL=text-embedding-3-small
```

## If Using Ollama

```bash
# Install Ollama
# Visit https://ollama.ai/ and download

# Pull required models
ollama pull nomic-embed-text
ollama pull llama3.2:3b

# Verify Ollama is running
curl http://localhost:11434/api/tags
```

## Import Documentation to Neo4j

Your HTML files are already in: `/Users/jeff/sandbox/vscode/mcp-servers/ieam-graphrag/data/ieam-html`

```bash
# Build the project
npm run build

# Run the import (this will take 10-30 minutes depending on file count)
npm run import
```

Expected output:
```
✓ Configuration validated
✓ Connected to Neo4j
✓ Embedding provider initialized
✓ Found 150 HTML files
✓ Parsing documents...
✓ Generating embeddings...
✓ Creating graph nodes...
✓ Creating relationships...
✓ Creating vector indexes...
✓ Import completed!

Statistics:
- Documents: 150
- Sections: 450
- Entities: 320
- Relationships: 2,500
```

## Start the API Server

```bash
# Development mode (with auto-reload)
npm run dev

# Production mode
npm start
```

Server will start at: `http://localhost:3000`

## Test the API

### 1. Health Check

```bash
curl http://localhost:3000/api/health
```

### 2. Query Documentation

```bash
curl -X POST http://localhost:3000/api/query \
  -H "Content-Type: application/json" \
  -d '{
    "query": "How to register an edge node in IEAM?"
  }'
```

### 3. Get Graph Statistics

```bash
curl http://localhost:3000/api/graph/stats
```

### 4. Search for Entities

```bash
curl "http://localhost:3000/api/graph/search?q=edge+node"
```

## Example Queries

Try these queries:

1. "How to register an edge node in IEAM?"
2. "What is the management hub?"
3. "How to deploy a service to edge nodes?"
4. "What are deployment policies?"
5. "How to configure the agent?"

## Project Structure

```
ieam-graphrag/
├── src/
│   ├── config/           # Configuration management
│   ├── parsers/          # HTML document parser
│   ├── embeddings/       # Ollama & OpenAI providers
│   ├── graph/            # Neo4j client & operations
│   ├── graphrag/         # Query processing engine
│   ├── api/              # Express REST API
│   └── utils/            # Helper functions
├── data/
│   └── ieam-html/        # Your HTML documentation
├── docs/                 # Documentation
└── logs/                 # Application logs
```

## What Happens During Import?

1. **Parse HTML Files**
   - Extracts titles, sections, content
   - Identifies entities (edge nodes, agents, services, etc.)
   - Generates metadata

2. **Generate Embeddings**
   - Converts text to vector embeddings
   - Uses Ollama (local) or OpenAI (cloud)
   - Typical: 768 or 1536 dimensions

3. **Build Knowledge Graph**
   - Creates Document, Section, Entity, Topic nodes
   - Establishes relationships (HAS_SECTION, MENTIONS, RELATES_TO)
   - Adds similarity connections based on embeddings

4. **Create Vector Indexes**
   - Enables fast semantic search
   - Uses cosine similarity

## How GraphRAG Works

When you query "How to register an edge node?":

1. **Query Embedding**: Converts your question to a vector
2. **Vector Search**: Finds similar documents/sections in Neo4j
3. **Graph Traversal**: Expands context through relationships
4. **Context Building**: Aggregates relevant information
5. **Response Generation**: Uses LLM with enriched context

## Troubleshooting

### Can't connect to Neo4j

```bash
# Test connection
npm run test:neo4j

# Check credentials in .env
# Verify Neo4j instance is running in Aura console
```

### Ollama not working

```bash
# Check if Ollama is running
curl http://localhost:11434/api/tags

# Restart Ollama
# Pull models again
ollama pull nomic-embed-text
```

### Import fails

```bash
# Check logs
cat logs/app.log

# Verify HTML files exist
ls -la data/ieam-html

# Clear and retry
npm run clean:graph
npm run import
```

### Out of memory

```bash
# Increase Node.js memory
NODE_OPTIONS=--max-old-space-size=4096 npm run import
```

## Next Steps

1. **Explore Neo4j Browser**
   - Go to your Neo4j Aura console
   - Click "Open with Neo4j Browser"
   - Run queries to explore the graph

2. **Customize**
   - Modify entity extraction in `src/parsers/html-parser.ts`
   - Add custom relationship types
   - Adjust similarity thresholds

3. **Deploy**
   - See `docs/DEPLOYMENT.md` for production deployment
   - Add authentication
   - Set up monitoring

## Useful Commands

```bash
# Development
npm run dev              # Start with auto-reload
npm run build            # Compile TypeScript
npm start                # Start production server

# Import
npm run import           # Import HTML to Neo4j
npm run clean:graph      # Clear Neo4j database

# Testing
npm run test:neo4j       # Test Neo4j connection
npm run test:query       # Test query functionality
npm run test:config      # Validate configuration

# Utilities
npm run stats            # Show graph statistics
npm run lint             # Lint code
npm run format           # Format code
```

## API Endpoints

### POST /api/query
Query the documentation

**Request:**
```json
{
  "query": "How to register an edge node?",
  "maxResults": 5,
  "includeGraph": true
}
```

**Response:**
```json
{
  "answer": "To register an edge node...",
  "sources": [...],
  "graph": {...},
  "processingTime": 1250
}
```

### GET /api/graph/stats
Get graph statistics

**Response:**
```json
{
  "nodes": {
    "Document": 150,
    "Section": 450,
    "Entity": 320
  },
  "relationships": {...},
  "totalNodes": 920,
  "totalRelationships": 2500
}
```

### GET /api/graph/search?q=term
Search for entities

**Response:**
```json
{
  "results": [
    {
      "id": "...",
      "name": "Edge Node",
      "type": "Concept",
      "relevance": 0.95
    }
  ]
}
```

### GET /api/health
Health check

**Response:**
```json
{
  "status": "healthy",
  "neo4j": "connected",
  "embedding": "available"
}
```

## Performance Tips

1. **Use OpenAI for faster embeddings** (if budget allows)
2. **Process in batches** (default: 100 documents)
3. **Adjust similarity threshold** (default: 0.75)
4. **Enable caching** for frequent queries
5. **Monitor Neo4j memory** in Aura console

## Support

- **Documentation**: See `docs/` folder
- **Implementation Guide**: `docs/IMPLEMENTATION_GUIDE.md`
- **Logs**: Check `logs/app.log` and `logs/error.log`
- **Neo4j**: https://community.neo4j.com/

## Estimated Costs

### Ollama (Local)
- **Cost**: Free
- **Requirements**: 8GB RAM, decent CPU
- **Speed**: ~10-20 embeddings/second

### OpenAI (Cloud)
- **Embeddings**: ~$0.0001 per 1K tokens
- **LLM**: ~$0.03 per 1K tokens (GPT-4)
- **Estimated**: $5-10 for full import + queries

### Neo4j Aura
- **Free Tier**: Available for testing
- **Paid**: Starts at $65/month
- **Recommendation**: Start with free tier

## Success Checklist

- [ ] Neo4j Aura instance created
- [ ] Embedding provider configured (Ollama or OpenAI)
- [ ] Dependencies installed (`npm install`)
- [ ] Environment configured (`.env` file)
- [ ] HTML files in `data/ieam-html/`
- [ ] Import completed successfully
- [ ] API server running
- [ ] Test query returns results

---

**Ready to start?** Run `npm install` and configure your `.env` file!