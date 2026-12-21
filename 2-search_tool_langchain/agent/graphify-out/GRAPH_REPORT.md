# Graph Report - agent  (2026-11-28)

## Corpus Check
- Corpus is ~4,870 words - fits in a single context window. You may not need a graph.

## Summary
- 129 nodes · 223 edges · 8 communities
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 1 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Web Pipeline & Zod Schemas
- package.json Metadata
- Routing & LCEL Concepts
- Express Server & Deps
- Direct Path & Final Validation
- Models, Env & LLM Providers
- tsconfig Settings
- URL Fetching Utility

## God Nodes (most connected - your core abstractions)
1. `compilerOptions` - 11 edges
2. `getChatModel()` - 10 edges
3. `@langchain/core` - 9 edges
4. `openUrl()` - 6 edges
5. `summarize()` - 6 edges
6. `repairSearchAns()` - 5 edges
7. `candidate` - 5 edges
8. `webSearch()` - 5 edges
9. `express` - 4 edges
10. `zod` - 4 edges

## Surprising Connections (you probably didn't know these)
- `LLM repair of invalid final answer` --references--> `repairSearchAns()`  [EXTRACTED]
  readme.md → src/search_tool/finalValidate.ts
- `candidate internal format {answer, sources, mode}` --references--> `candidate`  [EXTRACTED]
  readme.md → src/search_tool/types.ts
- `MODEL_PROVIDER multi-LLM selection (OpenAI/Gemini/Groq)` --references--> `getChatModel()`  [EXTRACTED]
  readme.md → src/shared/models.ts
- `Tavily web search` --references--> `webSearch()`  [EXTRACTED]
  readme.md → src/utils/webSearch.ts
- `POST /search endpoint` --references--> `searchRouter`  [EXTRACTED]
  readme.md → src/routes/search_lcel.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Search agent request flow (router -> branch -> validate)** — src_search_tool_routestrategy_routerstep, src_search_tool_searchchain_branch, src_search_tool_finalvalidate_finalvalidateandpolish, src_search_tool_webpipeline_webpath, src_search_tool_directpipeline_directpath [EXTRACTED 1.00]
- **Web path steps (search -> open/summarize -> compose)** — src_search_tool_webpipeline_websearchstep, src_search_tool_webpipeline_openandsummarizestep, src_search_tool_webpipeline_composestep [EXTRACTED 1.00]

## Communities (8 total, 0 thin omitted)

### Community 0 - "Web Pipeline & Zod Schemas"
Cohesion: 0.15
Nodes (18): Promise.allSettled parallel page summarization, Tavily web search, Zod data contracts at boundaries, openAndSummarizeStep, webSearchStep, OpenUrlInputSchema, SearchAnswer, SummarizeInputSchema (+10 more)

### Community 1 - "package.json Metadata"
Cohesion: 0.12
Nodes (20): author, description, devDependencies, tsx@^4.20.6, @types/cors@^2.8.19, @types/html-to-text@^9.0.4, @types/node@^24.9.1, typescript@^5.9.3 (+12 more)

### Community 2 - "Routing & LCEL Concepts"
Cohesion: 0.16
Nodes (16): Direct vs Web answering modes, LCEL (LangChain Expression Language), RunnableBranch, RunnableLambda, RunnableSequence, Agent de recherche (cheatsheet LangChain.js), directPath, routerStep (+8 more)

### Community 3 - "Express Server & Deps"
Cohesion: 0.12
Nodes (17): dependencies, cors@^2.8.5, dotenv@^17.2.3, express@^4.21.2, @google/generative-ai@^0.24.1, @langchain/classic@^1.0.1, @types/express@^4.17.25, POST /search endpoint (+9 more)

### Community 4 - "Direct Path & Final Validation"
Cohesion: 0.22
Nodes (12): @langchain/core@^1.0.2, candidate internal format {answer, sources, mode}, LLM repair of invalid final answer, MODEL_PROVIDER multi-LLM selection (OpenAI/Gemini/Groq), @langchain/core, extractJson(), finalValidateAndPolish, repairSearchAns() (+4 more)

### Community 5 - "Models, Env & LLM Providers"
Cohesion: 0.17
Nodes (11): @langchain/google-genai@^1.0.0, @langchain/groq@^1.0.0, @langchain/openai@^1.0.0, zod@^4.1.12, @langchain/google-genai, @langchain/groq, @langchain/openai, zod (+3 more)

### Community 6 - "tsconfig Settings"
Cohesion: 0.15
Nodes (12): compilerOptions, esModuleInterop, lib, module, moduleResolution, noEmit, resolveJsonModule, skipLibCheck (+4 more)

### Community 7 - "URL Fetching Utility"
Cohesion: 0.36
Nodes (7): html-to-text@^9.0.5, html-to-text, collapseWhitespace(), openUrl(), safeText(), validateUrl(), OpenUrlOutputSchema

## Knowledge Gaps
- **5 isolated node(s):** `Promise.allSettled parallel page summarization`, `Tavily web search`, `Zod data contracts at boundaries`, `POST /search endpoint`, `MODEL_PROVIDER multi-LLM selection (OpenAI/Gemini/Groq)`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 31 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `@langchain/core` connect `Direct Path & Final Validation` to `Web Pipeline & Zod Schemas`, `package.json Metadata`, `Routing & LCEL Concepts`, `Models, Env & LLM Providers`?**
  _High betweenness centrality (0.190) - this node is a cross-community bridge._
- **What connects `Promise.allSettled parallel page summarization`, `Tavily web search`, `Zod data contracts at boundaries` to the rest of the system?**
  _5 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Web Pipeline & Zod Schemas` be split into smaller, more focused modules?**
  _Cohesion score 0.1471861471861472 - nodes in this community are weakly interconnected._
- **Why does `dependencies` connect `Express Server & Deps` to `package.json Metadata`, `Direct Path & Final Validation`, `Models, Env & LLM Providers`, `URL Fetching Utility`?**
  _High betweenness centrality (0.070) - this node is a cross-community bridge._
- **Should `package.json Metadata` be split into smaller, more focused modules?**
  _Cohesion score 0.11904761904761904 - nodes in this community are weakly interconnected._
- **Why does `zod` connect `Models, Env & LLM Providers` to `Web Pipeline & Zod Schemas`, `package.json Metadata`?**
  _High betweenness centrality (0.070) - this node is a cross-community bridge._
- **Should `Express Server & Deps` be split into smaller, more focused modules?**
  _Cohesion score 0.12418300653594772 - nodes in this community are weakly interconnected._