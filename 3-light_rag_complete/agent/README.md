# Light RAG + Search LCEL — cheatsheet backend

## L'idée à retenir

Ce backend Express expose **deux fonctionnalités indépendantes** qui partagent la même couche « modèle » (`getChatModel`) :

| Fonctionnalité | Route | Principe |
|---|---|---|
| **Recherche LCEL** | `POST /search` | Une chaîne LCEL décide si la question nécessite le **web** (Tavily + lecture des pages + résumés) ou une réponse **directe** du LLM. |
| **Light RAG (KB)** | `POST /kb/ingest`, `POST /kb/ask`, `POST /kb/reset` | On **indexe** du texte (découpage → embeddings → vector store en mémoire), puis on **répond** uniquement à partir des chunks les plus proches de la question. |

Pas de graphe d'états ici : tout est composé avec **LCEL** (`RunnableSequence`, `RunnableBranch`, `RunnableLambda`) ou avec de simples fonctions `async`.

## Vue d'ensemble

```mermaid
flowchart TD
    subgraph SEARCH["POST /search : chaîne LCEL"]
        direction TB
        Q([q]) --> R["routerStep<br/>validation Zod + routeStrategy"]
        R --> B{"mode ?"}
        B -->|"web"| W["webPath<br/>Tavily puis openUrl puis summarize puis compose"]
        B -->|"direct"| D["directPath<br/>LLM seul, sans sources"]
        W --> FV["finalValidateAndPolish<br/>Zod + réparation LLM"]
        D --> FV
        FV --> O1(["{ answer, sources: url[] }"])
    end

    subgraph KB["Light RAG : /kb"]
        direction TB
        T([text]) --> CH["chunkText<br/>1000 car., overlap 150"]
        CH --> EM["embeddings<br/>openai ou gemini"]
        EM --> VS[("MemoryVectorStore<br/>RAM")]
        QQ([query, k]) --> EQ["embedQuery"]
        EQ --> SS["similaritySearchVectorWithScore<br/>top k"]
        VS --> SS
        SS --> CTX["buildContext<br/>[#1] source #chunkId"]
        CTX --> LL["LLM<br/>répond uniquement avec le contexte"]
        LL --> O2(["{ answer, sources, confidence }"])
    end
```

## Les couches, dans l'ordre

### 1. Configuration — `src/shared/env.ts` et `src/index.ts`

`env.ts` valide `process.env` avec **Zod** : `PORT`, `ALLOWED_ORIGIN`, `MODEL_PROVIDER` (`openai` | `gemini` | `groq`, défaut `groq`), les clés `OPENAI_API_KEY` / `GOOGLE_API_KEY` / `GROQ_API_KEY`, les noms de modèles, `SEARCH_PROVIDER` et `TAVILY_API_KEY`.

`index.ts` charge `dotenv`, active CORS (`ALLOWED_ORIGIN`), `express.json()` et monte deux routeurs : `/search` et `/kb`.

> `RAG_MODEL_PROVIDER` (choix du fournisseur d'**embeddings**) n'est **pas** dans `env.ts` : `store.ts` le lit directement dans `process.env` (défaut `gemini`).

### 2. Le modèle de chat — `src/shared/models.ts`

`getChatModel({ temperature })` renvoie un `BaseChatModel` selon `MODEL_PROVIDER` : `ChatGroq`, `ChatGoogleGenerativeAI` ou `ChatOpenAI` (cas par défaut). Température par défaut `0.2` : réponses stables.

### 3. Recherche LCEL — `src/search_tool/`

| Étape | Fichier | Rôle |
|---|---|---|
| `routerStep` | `routeStrategy.ts` | Valide `{ q }` (`SearchInputSchema`, min 5 car.), puis `routeStrategy(q)` renvoie `"web"` ou `"direct"`. |
| `branch` | `searchChain.ts` | `RunnableBranch` : `mode === "web"` → `webPath`, sinon `directPath`. |
| `webPath` | `webPipeline.ts` | `RunnableSequence` : `webSearchStep` → `openAndSummarizeStep` → `ComposeStep`. |
| `directPath` | `directPipeline.ts` | Un seul appel LLM, `sources: []`. |
| `finalValidateAndPolish` | `finalValidate.ts` | Valide `{ answer, sources }` avec `SearchAnswerSchema` ; en cas d'échec, **une** tentative de réparation par le LLM (JSON uniquement). |

La chaîne complète :

```ts
export const searchChain = RunnableSequence.from([
  routerStep,
  branch,
  finalValidateAndPolish,
]);
```

**`routeStrategy`** choisit `"web"` si la requête est longue (> 70 caractères), contient une année récente (2024–2039) ou correspond à un motif d'actualité : `top N`, `best`, `vs`, prix, `latest`, `news`, `release`, `deprecated`, `install`, `near me`... Sinon `"direct"`.

**`webPipeline.ts`** en détail :
1. `webSearch(q)` → API Tavily, 5 résultats normalisés (`title`, `url`, `snippet` de 220 car. max) ;
2. pour chacun des 5 premiers résultats, en parallèle (`Promise.allSettled`) : `openUrl` puis `summarize` ;
3. repli : si aucune page n'a pu être lue, on utilise les `snippet` ; s'il n'y a aucun résultat, le compose redevient une réponse directe ;
4. `ComposeStep` : le LLM répond **uniquement** avec les résumés (5–8 phrases) ; `sources` = les URLs.

Utilitaires (`src/utils/`) :

| Fichier | Rôle |
|---|---|
| `webSearch.ts` | Appel `POST https://api.tavily.com/search` (`Bearer TAVILY_API_KEY`). |
| `openUrl.ts` | Le LLM ne navigue pas : le code télécharge la page (http/https uniquement), `html-to-text` (ignore `nav`, `header`, `footer`, `script`, `style`), espaces compactés, **8000 car. max**. |
| `summarize.ts` | Tronque à 4000 car., résumé neutre de 5 à 8 phrases, 2500 car. max. |
| `schemas.ts` | Tous les schémas Zod (entrée, sortie, résultats, réponse finale). |

### 4. Light RAG — `src/light_rag_kb/`

Deux pipelines : **indexation** (préparer la connaissance) et **récupération + réponse** (l'utiliser).

| Fichier | Rôle |
|---|---|
| `chunk.ts` | Découpe en `Document` LangChain : `CHUNK_SIZE = 1000`, `CHUNK_OVERLAP = 150` (pas de 850). Métadonnées `{ source, chunkId }`. |
| `store.ts` | Choisit le fournisseur d'embeddings (`openai` → `text-embedding-3-small`, `gemini` → `gemini-embedding-001`), garde un **singleton** `MemoryVectorStore`, expose `addChunks` et `resetStore`. |
| `ingest.ts` | `ingestText({ text, source })` : `trim` → `chunkText` → `addChunks` → `{ docCount, chunkCount, source }`. |
| `ask.ts` | `askKB(query, k)` : embedding de la question, recherche des `k` chunks les plus proches, prompt de contexte, réponse LLM, sources et confiance. |

Détails de `askKB` :
1. `store.embeddings.embedQuery(query)` : **même modèle d'embeddings** que pour l'indexation (sinon les espaces vectoriels ne correspondent pas) ;
2. `similaritySearchVectorWithScore(vector, k)` → paires `[Document, score]` ;
3. `buildContext` produit des blocs `[#1] source #chunkId` + texte, séparés par `---` ;
4. le `SystemMessage` impose : répondre **uniquement** avec le contexte, dire si l'information est absente, 4–5 phrases, ne rien inventer ; réponse tronquée à 1500 car. ;
5. `confidence` dérive des scores de similarité (bornés entre 0 et 1), arrondie à 2 décimales.

Le store est **en mémoire** : tout est perdu au redémarrage. `getVectorStore()` recrée un store vide si `RAG_MODEL_PROVIDER` change.

### 5. Exposer en HTTP — `src/routes/`

| Route | Corps validé (Zod) | Réponse |
|---|---|---|
| `POST /search` | `{ q: string (min 5) }` | `200 { answer, sources: string[] }` ou `400 { error }` |
| `POST /kb/ingest` | `{ text: string (min 1), source?: string }` | `200 { ok: true, docCount, chunkCount, source }` ou `400` |
| `POST /kb/ask` | `{ query: string (min 3), k?: int 1..10 }` (défaut `k = 2`) | `200 { answer, sources: { source, chunkId }[], confidence }` ou `400` |
| `POST /kb/reset` | aucun | `200 { ok: true, cleared: true }` |

### 6. Ce que fait le front (rappel)

`client/src/lib/config.ts` lit `NEXT_PUBLIC_API_URL`.
- `app/page.tsx` : chat « Search V1 », envoie `POST /search` avec `{ q }`, affiche la réponse, le temps et les sources cliquables.
- `app/kb/page.tsx` : deux cartes. *Add to KB* → `POST /kb/ingest` ; *Your Question* → `POST /kb/ask` avec `{ query, k }`, affiche réponse, temps et sources `source#chunkId`.

## LCEL et RAG en une phrase

**LCEL** compose des étapes (`Runnable`) en chaîne ou en branche conditionnelle ; **RAG** = *retrieve then generate* : on cherche d'abord les passages pertinents dans une base vectorielle, puis on demande au LLM de répondre **seulement** avec eux.

## Focus LangChain — où il intervient dans ce projet (et pourquoi pas LangGraph)

Ce backend contient **deux usages différents de LangChain** : de la composition **LCEL** pour la recherche, et des **briques RAG** (documents, embeddings, vector store) appelées « à la main » pour la KB. **LangGraph n'est pas utilisé** : il n'est pas dans le `package.json` et il n'y a ni `StateGraph`, ni checkpointer, ni `interrupt`. Pour un exemple LangGraph, voir `4-langgraph_task_manager_agent_complete`.

### Qui fait quoi

| Rôle | Brique LangChain | Où dans le code |
|---|---|---|
| Enchaîner des étapes | `RunnableSequence` | `search_tool/searchChain.ts`, `webPipeline.ts` |
| Choisir un chemin | `RunnableBranch` | `search_tool/searchChain.ts` |
| Transformer une fonction en étape | `RunnableLambda` | `routeStrategy.ts`, `webPipeline.ts`, `directPipeline.ts`, `finalValidate.ts` |
| Parler au LLM | `ChatGroq` / `ChatGoogleGenerativeAI` / `ChatOpenAI`, typés `BaseChatModel` | `shared/models.ts` (`getChatModel`) |
| Formater les messages | `SystemMessage`, `HumanMessage` | `ask.ts`, `directPipeline.ts`, `webPipeline.ts`, `summarize.ts`, `finalValidate.ts` |
| Représenter un chunk | `Document { pageContent, metadata }` | `light_rag_kb/chunk.ts` |
| Transformer du texte en vecteur | `OpenAIEmbeddings` ou `GoogleGenerativeAIEmbeddings` | `light_rag_kb/store.ts` |
| Stocker et chercher les vecteurs | `MemoryVectorStore` (`@langchain/classic`) | `light_rag_kb/store.ts`, `ask.ts` |

### La règle à retenir

> **Recherche = LCEL** (des runnables emboîtés : la sortie de l'étape N est l'entrée de N+1).
> **RAG = briques LangChain assemblées par du code TypeScript classique** (fonctions `async` qui s'appellent), sans `Runnable`.

C'est le même `getChatModel()` qui sert aux deux, ce qui explique que le LLM soit interchangeable (Groq, Gemini, OpenAI) partout.

### Diagramme 1 — la recherche : les runnables emboîtés

Chaque cadre est un runnable. `searchChain` contient 3 étapes ; l'étape 2 est un `RunnableBranch` qui contient lui-même un `RunnableSequence` (`webPath`). Les libellés sur les flèches sont la **forme des données**.

```mermaid
flowchart TD
    IN(["searchChain.invoke({ q })"])

    subgraph SEQ["searchChain = RunnableSequence.from([ routerStep, branch, finalValidateAndPolish ])"]
        S1["ETAPE 1 : routerStep<br/>RunnableLambda<br/>valide q puis choisit mode"]

        subgraph BR["ETAPE 2 : branch = RunnableBranch.from([ condition web, defaut direct ])"]
            COND{"input.mode === web ?"}

            subgraph WP["webPath = RunnableSequence.from([ 3 etapes ])"]
                W1["webSearchStep<br/>RunnableLambda<br/>Tavily"]
                W2["openAndSummarizeStep<br/>RunnableLambda<br/>top 5, allSettled"]
                W3["ComposeStep<br/>RunnableLambda<br/>LLM + resumes"]
                W1 -->|"q, mode, results"| W2
                W2 -->|"q, pageSummaries, fallback"| W3
            end

            DP["directPath<br/>RunnableLambda<br/>LLM seul<br/>branche par defaut"]
        end

        S3["ETAPE 3 : finalValidateAndPolish<br/>RunnableLambda<br/>Zod + reparation LLM"]
    end

    OUT(["answer, sources"])

    IN -->|"q"| S1
    S1 -->|"q, mode"| COND
    COND -->|"oui : mode web"| W1
    COND -->|"non : mode direct"| DP
    W3 -->|"candidate"| S3
    DP -->|"candidate"| S3
    S3 --> OUT
```

| Étape (runnable) | Entrée | Sortie |
|---|---|---|
| `routerStep` | `{ q }` | `{ q, mode }` |
| `directPath` | `{ q, mode }` | `candidate { answer, sources: [], mode: "direct" }` |
| `webSearchStep` | `{ q, mode }` | `{ q, mode, results }` |
| `openAndSummarizeStep` | `{ q, mode, results }` | `{ q, mode, results, pageSummaries, fallback }` |
| `ComposeStep` | `{ q, pageSummaries, mode, fallback }` | `candidate { answer, sources: urls, mode: "web" }` |
| `finalValidateAndPolish` | `candidate` | `{ answer, sources }` |

À noter : `directPath` et `webPath` produisent le **même type** (`candidate`), donc l'étape 3 ignore quel chemin a été pris. Il n'existe pas de classe « RunnableChain » : `searchChain` est un `RunnableSequence`.

### Diagramme 2 — le RAG : quelles briques sont LangChain ?

Bleu = objet ou méthode LangChain. Gris = code maison. Le RAG n'utilise **aucun** `Runnable` : c'est `askKB` qui appelle chaque brique l'une après l'autre.

```mermaid
flowchart LR
    subgraph ING["Indexation : POST /kb/ingest"]
        direction TB
        T["texte brut"] --> CK["chunkText<br/>decoupe maison 1000 / 150"]
        CK --> D["Document[]<br/>pageContent + metadata source, chunkId"]
        D --> AD["MemoryVectorStore.addDocuments"]
        AD --> EM["Embeddings.embedDocuments<br/>OpenAI ou Google"]
    end

    VS[("MemoryVectorStore<br/>vecteurs en RAM")]
    EM --> VS

    subgraph ASK["Question : POST /kb/ask"]
        direction TB
        Q["query"] --> EQ["store.embeddings.embedQuery"]
        EQ --> SS["similaritySearchVectorWithScore<br/>top k"]
        SS --> BC["buildContext<br/>blocs numerotes maison"]
        BC --> MSG["SystemMessage + HumanMessage"]
        MSG --> LLM["BaseChatModel.invoke<br/>getChatModel"]
        LLM --> R(["answer, sources, confidence"])
    end

    VS --> SS

    classDef lc fill:#e3f2fd,stroke:#1e88e5,color:#0d47a1
    classDef own fill:#f5f5f5,stroke:#9e9e9e,color:#424242
    class D,AD,EM,VS,EQ,SS,MSG,LLM lc
    class CK,BC,T,Q,R own
```

Exemple concret du découpage (`CHUNK_SIZE = 1000`, `CHUNK_OVERLAP = 150`, pas de 850) pour un texte de 2300 caractères :

| `chunkId` | Plage de caractères | Contenu |
|---|---|---|
| 0 | `[0 : 1000]` | début du texte |
| 1 | `[850 : 1850]` | recouvre 150 car. du chunk 0 |
| 2 | `[1700 : 2300]` | recouvre 150 car. du chunk 1, fin du texte |

Chaque chunk devient un `Document { pageContent, metadata: { source, chunkId } }`. Ces métadonnées reviennent ensuite dans les `sources` de la réponse.

### Diagramme 3 — les objets LangChain qu'on manipule

```mermaid
classDiagram
    class Runnable {
        +invoke(input) output
    }
    class RunnableLambda
    class RunnableSequence
    class RunnableBranch

    class BaseChatModel {
        +invoke(messages) AIMessage
    }
    class ChatGroq
    class ChatGoogleGenerativeAI
    class ChatOpenAI

    class Embeddings {
        +embedQuery(text) vecteur
        +embedDocuments(textes) vecteurs
    }
    class OpenAIEmbeddings
    class GoogleGenerativeAIEmbeddings

    class Document {
        +pageContent
        +metadata
    }
    class MemoryVectorStore {
        +addDocuments(docs)
        +similaritySearchVectorWithScore(vecteur, k)
    }

    Runnable <|-- RunnableLambda
    Runnable <|-- RunnableSequence
    Runnable <|-- RunnableBranch
    BaseChatModel <|-- ChatGroq
    BaseChatModel <|-- ChatGoogleGenerativeAI
    BaseChatModel <|-- ChatOpenAI
    Embeddings <|-- OpenAIEmbeddings
    Embeddings <|-- GoogleGenerativeAIEmbeddings
    MemoryVectorStore o-- Embeddings : utilise
    MemoryVectorStore o-- Document : stocke
```

Deux familles à ne pas confondre : à gauche les **runnables** (composition LCEL, recherche), à droite les **briques RAG** (modèles, embeddings, vector store). `BaseChatModel` est elle-même un runnable côté LangChain, mais ici on l'appelle directement avec `model.invoke([...])`.

### Le code, en 12 lignes

```ts
// Recherche : LCEL
const searchChain = RunnableSequence.from([routerStep, branch, finalValidateAndPolish]);
await searchChain.invoke({ q: "latest iPhone price" });

// RAG : briques LangChain appelées à la main
const docs = chunkText(text, source);                          // Document[]
await getVectorStore().addDocuments(docs);                     // embeddings + stockage RAM

const store = getVectorStore();
const vector = await store.embeddings.embedQuery(query);       // même modèle qu'à l'indexation
const pairs = await store.similaritySearchVectorWithScore(vector, k); // [Document, score][]
const res = await getChatModel().invoke([
  new SystemMessage("Réponds uniquement avec le contexte"),
  new HumanMessage(`Question: ${query}\nContexte: ${context}`),
]);
```

> **Pour aller plus loin :** le RAG pourrait aussi s'écrire en LCEL (retriever → prompt → modèle → parser) ou en LangGraph (nœuds `retrieve` puis `generate`). Ici il reste volontairement « léger » : aucune abstraction, tout est visible dans `ask.ts`.

## Chronologie d'appel — Recherche LCEL

Lecture de haut en bas : chaque flèche est un appel, dans l'ordre exact d'exécution.

```mermaid
sequenceDiagram
    autonumber
    actor User as Utilisateur
    participant FE as Front Next.js<br/>app/page.tsx
    participant EX as Express<br/>src/index.ts
    participant RT as Route<br/>routes/search_lcel.ts
    participant CH as searchChain<br/>RunnableSequence
    participant RS as routerStep<br/>routeStrategy.ts
    participant WP as webPath<br/>webPipeline.ts
    participant TV as Tavily API
    participant WEB as Pages web<br/>openUrl.ts
    participant LLM as getChatModel<br/>groq / gemini / openai
    participant FV as finalValidateAndPolish<br/>finalValidate.ts

    User->>FE: saisit une question et clique Send
    FE->>EX: fetch POST /search<br/>body JSON { q }
    Note over EX: cors(ALLOWED_ORIGIN), express.json()
    EX->>RT: app.use("/search", searchRouter)
    RT->>RT: SearchInputSchema.parse(body) (Zod)
    RT->>CH: runSearch(input) puis searchChain.invoke
    CH->>RS: routerStep
    RS->>RS: routeStrategy(q) : web ou direct

    alt mode = web
        CH->>WP: RunnableBranch vers webPath
        WP->>TV: webSearch(q) : POST /search (5 résultats)
        TV-->>WP: title, url, snippet
        loop 5 premiers résultats, en parallèle (allSettled)
            WP->>WEB: openUrl(url) : fetch + html-to-text (8000 car.)
            WEB-->>WP: contenu texte
            WP->>LLM: summarize(contenu) : 5 à 8 phrases
            LLM-->>WP: summary
        end
        Note over WP: si tout échoue, repli sur les snippets
        WP->>LLM: ComposeStep : question + résumés
        LLM-->>WP: answer, sources = urls, mode web
    else mode = direct
        CH->>LLM: directPath : question seule
        LLM-->>CH: answer, sources = [], mode direct
    end

    CH->>FV: candidate { answer, sources, mode }
    FV->>FV: SearchAnswerSchema.safeParse
    opt schéma invalide
        FV->>LLM: repairSearchAns : corrige le JSON
        LLM-->>FV: JSON { answer, sources }
    end
    FV-->>CH: { answer, sources }
    CH-->>RT: résultat
    RT-->>EX: res.status(200).json(result)
    EX-->>FE: HTTP 200
    FE-->>User: affiche réponse, temps et sources

    Note over RT,FE: erreur : 400 { error } et le front affiche un message d'échec
```

## Chronologie d'appel — Light RAG (ingestion puis question)

Le flux se fait en **deux appels HTTP indépendants** : d'abord l'indexation, puis autant de questions que souhaité.

```mermaid
sequenceDiagram
    autonumber
    actor User as Utilisateur
    participant FE as Front Next.js<br/>app/kb/page.tsx
    participant EX as Express<br/>src/index.ts
    participant RT as Route<br/>routes/light_rag_kb.ts
    participant IN as ingest.ts<br/>ingestText
    participant CK as chunk.ts<br/>chunkText
    participant ST as store.ts<br/>MemoryVectorStore
    participant EMB as Embeddings<br/>openai ou gemini
    participant AK as ask.ts<br/>askKB
    participant LLM as getChatModel

    rect rgb(235, 245, 255)
    Note over User,LLM: PHASE 1 - indexation (ingestion)
    User->>FE: colle un texte et un label puis clique Ingest to KB
    FE->>EX: fetch POST /kb/ingest<br/>body JSON { text, source }
    EX->>RT: app.use("/kb", kbRouter)
    RT->>RT: IngestBody.parse(body) (Zod)
    RT->>IN: ingestText({ text, source })
    IN->>IN: trim, source par défaut "pasted text"
    IN->>CK: chunkText(raw, source)
    CK-->>IN: Document[] (1000 car., overlap 150, metadata source + chunkId)
    IN->>ST: addChunks(docs)
    ST->>ST: getVectorStore() : singleton, créé au premier appel
    ST->>EMB: addDocuments : embeddings de chaque chunk
    EMB-->>ST: vecteurs
    ST-->>IN: chunkCount
    IN-->>RT: { docCount: 1, chunkCount, source }
    RT-->>EX: res.status(200).json({ ok: true, ... })
    EX-->>FE: HTTP 200
    FE-->>User: "Ingested N from source"
    end

    rect rgb(240, 255, 240)
    Note over User,LLM: PHASE 2 - récupération et réponse
    User->>FE: saisit une question et un Top K puis clique Ask KB
    FE->>EX: fetch POST /kb/ask<br/>body JSON { query, k }
    EX->>RT: kbRouter
    RT->>RT: AskBody.parse(body) (Zod)
    RT->>AK: askKB(query, k ou 2)
    AK->>ST: getVectorStore()
    AK->>EMB: embedQuery(query) : même modèle qu'à l'indexation
    EMB-->>AK: vecteur de la question
    AK->>ST: similaritySearchVectorWithScore(vecteur, k)
    ST-->>AK: [Document, score] x k
    AK->>AK: buildContext : blocs "[#i] source #chunkId"
    AK->>LLM: SystemMessage (contexte uniquement) + question + contexte
    LLM-->>AK: réponse (1500 car. max)
    AK->>AK: sources = source + chunkId, confidence depuis les scores
    AK-->>RT: { answer, sources, confidence }
    RT-->>EX: res.status(200).json(result)
    EX-->>FE: HTTP 200
    FE-->>User: affiche réponse, temps et sources
    end

    opt reset de la base
        FE->>EX: fetch POST /kb/reset
        EX->>RT: kbRouter
        RT->>ST: resetStore() : store = null
        RT-->>FE: { ok: true, cleared: true }
    end

    Note over RT,FE: erreur : 400 { error } (corps invalide ou clé API manquante)
```

**À retenir en une ligne :**
- **Search** : `POST /search` → `routerStep` → `web` (Tavily → pages → résumés → compose) ou `direct` → `finalValidateAndPolish` → `{ answer, sources }`.
- **RAG** : `POST /kb/ingest` → `chunkText` → embeddings → `MemoryVectorStore` ; puis `POST /kb/ask` → `embedQuery` → top-k → contexte → LLM → `{ answer, sources, confidence }`.

## Points d'attention (constatés dans le code)

- `Reset` du front (`kb/page.tsx`) n'est pas relié à `POST /kb/reset`.
- Le front limite `Top K` à 5 (`max={5}`), l'API accepte jusqu'à 10.
- `buildConfidence` **additionne** les scores au lieu de les moyenner : avec `k > 1`, la valeur peut dépasser 1.
- `finalValidateAndPolish` ne renvoie rien si la réparation échoue aussi.
- Les erreurs de `/kb/ask` renvoient le message `"Some error occured while ingesting"` (copié de `/kb/ingest`).
