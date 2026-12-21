# Agent Docs & FAQ avec RAG sur MongoDB Atlas — cheatsheet backend

## L'idée à retenir

L'utilisateur **téléverse des documents** (PDF, TXT, MD) dans une base de connaissances, puis **discute avec un agent** qui ne répond qu'à partir de ces documents. Deux flux HTTP indépendants :

1. **Ingestion** (`POST /kb/upload`) : charger → découper en chunks → embeddings → stocker dans **MongoDB Atlas Vector Search**.
2. **Chat** (`POST /agent/chat`) : l'agent reçoit l'historique de la conversation, **décide d'appeler l'outil `kb_search`**, lit les extraits retournés et répond en **JSON structuré** `{ answer, citations }`.

Différences avec les projets précédents :

| Projet | Orchestration | Mémoire / stockage |
|---|---|---|
| `3-light_rag` | fonctions + LCEL, pipeline fixe | vector store **en RAM** |
| `4-langgraph_task_manager` | `StateGraph` écrit à la main | `MemorySaver` en RAM |
| **`5-policy_agent`** | **agent à outils** (`createAgent` de `langchain`) : c'est le LLM qui décide d'appeler l'outil | **MongoDB Atlas** : vecteurs (`kb_chunks`) **et** historique (`conversations`) |

> `createAgent` (LangChain v1) s'exécute sur LangGraph en interne (boucle modèle → outils → modèle), mais ici on ne déclare pas de nœuds ni d'arêtes soi-même.

## Vue d'ensemble

```mermaid
flowchart TD
    subgraph ING["POST /kb/upload : ingestion"]
        direction TB
        F([fichier PDF, TXT ou MD]) --> L["01_loaders<br/>PDFLoader ou TextLoader"]
        L --> S["02_splitter<br/>RecursiveCharacterTextSplitter<br/>800 car., overlap 150"]
        S --> I["04_ingest<br/>metadata namespace, source, chunkId"]
        I --> E["OpenAIEmbeddings<br/>text-embedding-3-small"]
        E --> M[("MongoDB Atlas<br/>kb_chunks + kb_vector_index")]
    end

    subgraph CHAT["POST /agent/chat : agent à outils"]
        direction TB
        U([message, threadId]) --> TH["04_memory<br/>ensureThreadId + getHistory"]
        TH --> AG["03_agent<br/>createAgent gpt-4o-mini<br/>prompt 01_policy"]
        AG --> D{"le LLM appelle<br/>kb_search ?"}
        D -->|"oui"| T["02_tools kb_search<br/>retrieveRelevantChunks k = 2"]
        T --> M
        M --> T
        T -->|"contexts + confidence"| AG
        D -->|"non, ou après lecture"| R["réponse structurée<br/>{ answer, citations }"]
        R --> SV["appendToHistory<br/>collection conversations"]
    end
```

## Les couches, dans l'ordre

### 1. Configuration — `src/utils/env.ts`, `mongo.ts`, `openai.ts`, `src/index.ts`

- `env.ts` : charge `.env` (`dotenv`) et valide avec **Zod** `PORT` (défaut `5000`), `OPENAI_API_KEY`, `MONGODB_ATLAS_URI`, `MONGODB_DB_NAME`. Variable manquante → message et `process.exit(1)`. L'objet `env` est figé.
- `mongo.ts` : `getMongoClient()` et `getDb()` gardent un **client unique** (singleton) réutilisé partout.
- `openai.ts` : exporte `chatModel` (`gpt-4o-mini`, température `0.2`) et `embeddings` (`text-embedding-3-small`, vecteurs de 1536 dimensions).
- `index.ts` : CORS ouvert (`origin: "*"`), `express.json({ limit: "10mb" })`, routeurs `/kb` et `/agent`.

### 2. Pipeline de connaissance — `src/kb/`

Modèle mental en 6 briques : **lire → découper → embedder → stocker → récupérer → générer**.

| Fichier | Rôle |
|---|---|
| `01_loaders.ts` | `loadFileAsDocuments` : détecte le type (MIME ou extension). PDF → `PDFLoader` (`pdf-parse`), TXT/MD → `TextLoader`. Remplace `metadata.source` par le **nom d'origine** du fichier (pour les citations). Type inconnu → `[]`. |
| `02_splitter.ts` | `RecursiveCharacterTextSplitter` : `chunkSize = 800`, `chunkOverlap = 150`. Ajoute `_chunkIndex` et `source` par défaut `unknown_source`. |
| `03_vectorStore.ts` | Singleton `MongoDBAtlasVectorSearch` sur la collection **`kb_chunks`**, index **`kb_vector_index`**, `textKey: "text"`, `embeddingKey: "embedding"`. |
| `04_ingest.ts` | `ingestDocuments(namespace, chunks)` : ajoute les métadonnées stables `{ namespace, source, chunkId }` puis `vectorStore.addDocuments` (les embeddings sont **calculés automatiquement**). Retourne `{ ok, namespace, totalChunks, sources }`. |
| `05_retriever.ts` | `retrieveRelevantChunks(query, namespace = "default", k = 2)` : `similaritySearchWithScore` filtré sur `namespace`. `confidence` = **meilleur score**, borné à [0, 1], arrondi à 2 décimales. |

Un document stocké dans `kb_chunks` ressemble à :

```ts
{ text: "...", embedding: [/* 1536 nombres */], namespace: "default", source: "policy.pdf", chunkId: 0 }
```

### 3. L'agent — `src/agent/`

| Fichier | Rôle |
|---|---|
| `01_policy.ts` | `AGENT_SYSTEM_PROMPT` : agent « Docs & FAQ ». Il doit appeler `kb_search` pour toute question liée à la documentation, répondre **uniquement** avec les contextes retournés, dire `"I don't know based on the available documentation."` s'il n'y a rien (ou confiance très faible), et produire du **JSON valide** sans texte autour. |
| `02_tools.ts` | Outil **`kb_search`** (`tool()` de `langchain`, schéma Zod `{ question: string }`). Appelle `retrieveRelevantChunks(question, "default", 2)` et retourne `{ confidence, namespace, contexts: [{ source, chunkId, preview }] }` (`preview` = 400 car. max). |
| `03_agent.ts` | `createAgent({ model, tools, systemPrompt, responseFormat: providerStrategy(AgentResponseSchema) })`. `responseFormat` force la sortie `{ answer, citations[] }` (schéma Zod). `runProductAgent(messages)` invoque l'agent et lit `result.structuredResponse` ; sinon renvoie `{ answer: "", citations: [] }`. |
| `04_memory.ts` | Mémoire de conversation dans la collection **`conversations`** (index unique sur `threadId`). `ensureThreadId` (réutilise ou crée un id `nanoid(12)`), `getHistory`, `appendToHistory` (`$push` + `updatedAt`). |

> La règle « confiance trop faible → je ne sais pas » est **uniquement dans le prompt** : le code ne compare jamais `confidence` à un seuil.

### 4. Exposer en HTTP — `src/routes/`

| Route | Entrée | Réponse |
|---|---|---|
| `POST /kb/upload` | `multipart/form-data`, champ `file` (`multer`, dossier `uploads/`) | `200 { ok, namespace, totalChunks, sources }` ; `400` si pas de fichier, type non supporté ou aucun chunk ; `500` sinon |
| `POST /agent/chat` | JSON `{ message: string, threadId?: string }` | `200 { ok: true, threadId, answer, citations }` ; `400` si `message` vide ; `500 { ok: false, message }` |

Le namespace est fixé à `"default"` (route et outil).

### 5. Ce que fait le front (rappel)

`frontend/src/app/page.tsx` (Next.js, `NEXT_PUBLIC_API_BASE_URL`, défaut `http://localhost:5000`) :
- panneau **Upload KB** : `POST /kb/upload` avec un `FormData`, affiche la réponse d'ingestion ;
- zone de chat : `POST /agent/chat` avec `{ threadId, message }`, mémorise le `threadId` renvoyé, affiche la réponse et les citations sous forme de badges `source #chunkId`.

## Agent à outils et RAG en une phrase

Un **agent** laisse le LLM choisir quand appeler un **outil** ; ici l'outil `kb_search` fait la partie *retrieve* du **RAG** (recherche vectorielle dans Atlas), puis le LLM *génère* une réponse **citée** à partir des seuls extraits retournés, et l'historique est persisté par `threadId`.

## Focus LangChain et LangGraph — chaînes, branche et state de l'agent

Cette section isole le **moteur** : on oublie Express, MongoDB et le front pour ne garder que les objets LangChain / LangGraph et la façon dont ils s'emboîtent.

### Qui fait quoi

| Rôle | Bibliothèque | Où dans le code |
|---|---|---|
| Créer l'agent (boucle modèle ↔ outils) | **LangChain v1** : `createAgent` | `agent/03_agent.ts` |
| Imposer la forme `{ answer, citations }` | **LangChain** : `providerStrategy(AgentResponseSchema)` + Zod | `agent/03_agent.ts` |
| Déclarer l'outil | **LangChain** : `tool(fonction, { name, description, schema })` | `agent/02_tools.ts` |
| Parler au LLM | **LangChain** : `ChatOpenAI` | `utils/openai.ts` |
| Embeddings + recherche vectorielle | **LangChain** : `OpenAIEmbeddings`, `MongoDBAtlasVectorSearch` | `utils/openai.ts`, `kb/03_vectorStore.ts` |
| Charger / découper | **LangChain** : `PDFLoader`, `TextLoader`, `RecursiveCharacterTextSplitter`, `Document` | `kb/01_loaders.ts`, `kb/02_splitter.ts` |
| Boucle d'exécution, state des messages, branche « appeler un outil ? » | **LangGraph**, **à l'intérieur** de `createAgent` (vous ne l'écrivez pas) | invisible dans le code |
| Mémoire entre deux requêtes | **Ni l'un ni l'autre** : collection MongoDB `conversations`, gérée à la main | `agent/04_memory.ts` |

### La règle à retenir

> **`createAgent` = un petit graphe LangGraph déjà câblé** : un nœud *modèle*, un nœud *outils* et une **branche** qui décide de boucler ou de s'arrêter. Le **state** est la **liste des messages** qui grossit à chaque tour.
> Différence clé avec les projets 2 et 4 : ici **c'est le LLM qui décide de la branche** (il demande ou non un outil), pas une règle du code.

Aucun `RunnableSequence`, `RunnableBranch` ni `StateGraph` n'est écrit dans ce projet. L'ingestion est une suite de fonctions `async` appelées par la route ; le chat passe par un seul appel `ProductAgent.invoke(...)`.

### Diagramme 1 — l'agent emboîté dans l'application

Le grand cadre est **votre code** (Express, mémoire MongoDB). Le cadre du milieu est l'**agent LangChain**, qui contient un **graphe LangGraph** (la boucle). À l'intérieur, les objets LangChain : modèle, outil, retriever.

```mermaid
flowchart TD
    subgraph APP["VOTRE CODE : route POST /agent/chat"]
        direction TB
        H["getHistory + appendToHistory<br/>MongoDB conversations"]

        subgraph AG["LANGCHAIN : ProductAgent = createAgent(...)"]
            direction TB

            subgraph LG["LANGGRAPH interne : boucle modele et outils"]
                direction LR
                MOD["noeud modele<br/>ChatOpenAI gpt-4o-mini<br/>systemPrompt + outils lies"]
                BR{"branche<br/>tool_calls dans la reponse ?"}
                TLS["noeud outils<br/>execute kb_search"]
                MOD --> BR
                BR -->|"oui"| TLS
                TLS -->|"ToolMessage"| MOD
            end

            OUT["sortie structuree<br/>providerStrategy + Zod<br/>answer, citations"]
            BR -->|"non"| OUT
        end

        KB[("MongoDB Atlas<br/>kb_chunks<br/>MongoDBAtlasVectorSearch")]
        TLS -->|"retrieveRelevantChunks"| KB
        H -->|"history + message"| MOD
        OUT -->|"structuredResponse"| H
    end

    classDef lc fill:#e3f2fd,stroke:#1e88e5,color:#0d47a1
    classDef lg fill:#f3e5f5,stroke:#8e24aa,color:#4a148c
    classDef own fill:#f5f5f5,stroke:#9e9e9e,color:#424242
    class MOD,TLS,OUT,KB lc
    class BR lg
    class H own
```

### Diagramme 2 — la boucle de l'agent (états)

Un run de l'agent est un **cycle** : le modèle répond, éventuellement demande un outil, reçoit son résultat, répond de nouveau. Il s'arrête quand la réponse du modèle ne contient **plus** d'appel d'outil.

```mermaid
stateDiagram-v2
    [*] --> Modele : invoke avec les messages
    Modele --> Outils : la reponse contient tool_calls
    Outils --> Modele : ToolMessage ajoute aux messages
    Modele --> Sortie : la reponse ne contient plus tool_calls
    Sortie --> [*] : structuredResponse answer et citations
```

Ici, le plus souvent : `Modele` → `Outils` (un seul appel de `kb_search`) → `Modele` → `Sortie`. Si le LLM ne demande **aucun** outil, il passe directement de `Modele` à `Sortie` (réponse sans consulter la base).

### Diagramme 3 — la branche : qui décide ?

La branche de l'agent ressemble à `addConditionalEdges` (projet 4) ou `RunnableBranch` (projets 2 et 3), mais **la condition est décidée par le LLM**.

```mermaid
flowchart TD
    M["le modele repond<br/>message AI"]
    C{"le message contient<br/>des tool_calls ?"}
    T["noeud outils<br/>kb_search(question)"]
    S["fin de boucle<br/>parse Zod puis structuredResponse"]

    M --> C
    C -->|"oui : le LLM a demande un outil"| T
    T -->|"resultat renvoye au modele"| M
    C -->|"non : reponse finale"| S

    classDef lc fill:#e3f2fd,stroke:#1e88e5,color:#0d47a1
    class M,T,S lc
```

| | Projet 2 (LCEL) | Projet 4 (LangGraph) | Projet 5 (`createAgent`) |
|---|---|---|---|
| Qui décide du chemin | le **code** (`routeStrategy`, regex) | le **code** (`s.approved`) | le **LLM** (demande ou non un outil) |
| Mécanisme | `RunnableBranch` | `addConditionalEdges` | branche interne de `createAgent` |
| Prévisible ? | oui | oui | non : cadré seulement par le **prompt** (`01_policy.ts`) |
| Boucle possible ? | non | non | **oui** (modèle → outil → modèle) |

### Diagramme 4 — le state : la liste de messages qui grossit

Le state de l'agent est surtout la liste `messages`. À l'entrée, on lui passe l'historique MongoDB + le nouveau message ; à chaque tour, des messages sont **ajoutés** (jamais retirés).

```mermaid
flowchart LR
    subgraph E["ENTREE : messagesForAgent"]
        direction TB
        H1["anciens messages<br/>user et assistant"]
        U1["nouveau message user"]
    end

    subgraph T1["TOUR 1 : le modele"]
        A1["AI message<br/>tool_calls : kb_search question"]
    end

    subgraph T2["APRES l'outil"]
        TM["Tool message<br/>confidence, namespace, contexts"]
    end

    subgraph T3["TOUR 2 : le modele"]
        A2["AI message final<br/>JSON answer et citations"]
    end

    SR(["structuredResponse<br/>answer, citations"])

    H1 --> U1 --> A1 --> TM --> A2 --> SR

    classDef lc fill:#e3f2fd,stroke:#1e88e5,color:#0d47a1
    class A1,TM,A2,SR lc
```

| Après | Ce qui est ajouté au state |
|---|---|
| entrée | `[...history, message user]` (chargés depuis MongoDB) |
| modèle (1er tour) | un message AI avec `tool_calls` (`kb_search`, `{ question }`) |
| outil | un message *Tool* avec `{ confidence, namespace, contexts }` |
| modèle (2ᵉ tour) | un message AI final, parsé avec `AgentResponseSchema` |
| sortie | `structuredResponse` lu par `runProductAgent` |

> **Pas de checkpointer ici.** Contrairement au projet 4 (`MemorySaver` + `thread_id`), l'agent ne garde rien d'un appel à l'autre : c'est la route qui recharge l'historique depuis MongoDB et le **repasse en entier** à chaque requête.

### Diagramme 5 — l'anatomie de l'outil `kb_search`

`tool(...)` associe une **fonction TypeScript** à une **définition lisible par le LLM** (nom, description, schéma Zod). Le LLM ne voit jamais le code : il voit seulement cette définition et produit un appel `{ name, args }`.

```mermaid
flowchart LR
    subgraph DEF["tool( fonction, definition )"]
        direction TB
        N["name : kb_search"]
        D["description : Search the documentation KB"]
        Z["schema Zod : question string"]
        FN["fonction async<br/>retrieveRelevantChunks(question, default, 2)"]
    end

    LLM["LLM<br/>voit name, description, schema"]
    CALL["tool_call<br/>name kb_search<br/>args question"]
    VAL["validation Zod des args"]
    RES["resultat<br/>confidence, namespace,<br/>contexts source, chunkId, preview"]
    MSG["Tool message<br/>renvoye au modele"]

    N --> LLM
    D --> LLM
    Z --> LLM
    LLM --> CALL --> VAL --> FN --> RES --> MSG

    classDef lc fill:#e3f2fd,stroke:#1e88e5,color:#0d47a1
    class N,D,Z,FN,LLM,VAL lc
```

Les champs `source`, `chunkId` et `preview` du résultat sont ensuite **recopiés par le LLM** dans `citations` (consigne du prompt). Rien dans le code ne le garantit.

### Diagramme 6 — l'ingestion : les types qui circulent

L'ingestion est une **chaîne manuelle** : la route appelle chaque brique l'une après l'autre. Le point clé est la **forme de la donnée** à chaque étape ; presque tout est un `Document[]`.

```mermaid
flowchart LR
    F(["fichier<br/>path, mimetype, originalname"])
    L["01_loaders<br/>PDFLoader ou TextLoader"]
    D1["Document[]<br/>1 par page PDF ou 1 par fichier texte<br/>metadata.source = nom du fichier"]
    S["02_splitter<br/>RecursiveCharacterTextSplitter<br/>800 / 150"]
    D2["Document[]<br/>chunks<br/>+ _chunkIndex"]
    I["04_ingest<br/>ajoute namespace, source, chunkId"]
    D3["Document[]<br/>metadata namespace, source, chunkId"]
    V["MongoDBAtlasVectorSearch.addDocuments<br/>OpenAIEmbeddings.embedDocuments"]
    DB[("kb_chunks<br/>text, embedding, namespace, source, chunkId")]

    F --> L --> D1 --> S --> D2 --> I --> D3 --> V --> DB

    classDef lc fill:#e3f2fd,stroke:#1e88e5,color:#0d47a1
    classDef own fill:#f5f5f5,stroke:#9e9e9e,color:#424242
    class L,D1,S,D2,D3,V lc
    class F,I,DB own
```

### Diagramme 7 — les objets LangChain et ce qu'ils contiennent

```mermaid
l
```

### Le code, en 12 lignes

```ts
// 1. L'outil : fonction + définition pour le LLM
const kbSearchTool = tool(async ({ question }) => { /* retrieveRelevantChunks */ },
  { name: "kb_search", description: "...", schema: z.object({ question: z.string() }) });

// 2. L'agent : modèle + outils + prompt + forme de sortie (graphe LangGraph géré en interne)
const ProductAgent = createAgent({
  model: chatModel, tools: [kbSearchTool],
  systemPrompt: AGENT_SYSTEM_PROMPT,
  responseFormat: providerStrategy(AgentResponseSchema),
});

// 3. Un appel = une boucle complète, l'historique est passé à la main
const result = await ProductAgent.invoke({ messages: [...history, userMsg] });
return result.structuredResponse;   // { answer, citations }
```

## Chronologie d'appel — Ingestion d'un document

```mermaid
sequenceDiagram
    autonumber
    actor User as Utilisateur
    participant FE as Front Next.js<br/>page.tsx
    participant EX as Express<br/>src/index.ts
    participant RT as Route<br/>routes/kb.ts
    participant MU as multer<br/>uploads/
    participant LD as 01_loaders<br/>loadFileAsDocuments
    participant SP as 02_splitter<br/>splitDocuments
    participant IN as 04_ingest<br/>ingestDocuments
    participant VS as 03_vectorStore<br/>MongoDBAtlasVectorSearch
    participant EMB as OpenAIEmbeddings<br/>text-embedding-3-small
    participant DB as MongoDB Atlas<br/>kb_chunks

    User->>FE: ouvre Upload KB et choisit un fichier PDF, TXT ou MD
    FE->>EX: fetch POST /kb/upload<br/>FormData { file }
    Note over EX: cors("*"), express.json(10mb)
    EX->>RT: app.use("/kb", kbRouter)
    RT->>MU: upload.single("file")
    MU-->>RT: req.file { path, mimetype, originalname }
    RT->>LD: loadFileAsDocuments({ filePath, mimeType, originalName })
    LD-->>RT: Document[] (metadata.source = nom du fichier)
    RT->>SP: splitDocuments(rawDocs)
    SP-->>RT: chunks (800 car., overlap 150)
    RT->>IN: ingestDocuments("default", chunks)
    IN->>IN: ajoute namespace, source, chunkId à chaque chunk
    IN->>VS: getVectorStore() puis addDocuments(docs)
    VS->>EMB: embeddings des chunks
    EMB-->>VS: vecteurs (1536 dimensions)
    VS->>DB: insert { text, embedding, namespace, source, chunkId }
    DB-->>VS: ok
    VS-->>IN: ok
    IN-->>RT: { ok, namespace, totalChunks, sources }
    RT-->>EX: res.status(200).json(summary)
    EX-->>FE: HTTP 200
    FE-->>User: "Uploaded and ingested into KB"

    Note over RT,FE: erreur : 400 (fichier absent, type non supporté, aucun chunk) ou 500
```

## Chronologie d'appel — Question à l'agent

Lecture de haut en bas : chaque flèche est un appel, dans l'ordre exact d'exécution.

```mermaid
sequenceDiagram
    autonumber
    actor User as Utilisateur
    participant FE as Front Next.js<br/>page.tsx
    participant EX as Express<br/>src/index.ts
    participant RT as Route<br/>routes/agent.ts
    participant ME as 04_memory<br/>conversations
    participant AG as 03_agent<br/>runProductAgent
    participant LLM as ChatOpenAI<br/>gpt-4o-mini
    participant TL as 02_tools<br/>kb_search
    participant RE as 05_retriever<br/>retrieveRelevantChunks
    participant DB as MongoDB Atlas<br/>kb_chunks

    User->>FE: saisit une question et clique Send
    FE->>EX: fetch POST /agent/chat<br/>body JSON { threadId, message }
    EX->>RT: app.use("/agent", agentRouter)
    RT->>RT: vérifie que message n'est pas vide (sinon 400)
    RT->>ME: ensureThreadId(threadId)
    ME-->>RT: threadId existant ou nouveau (nanoid 12)
    RT->>ME: getHistory(threadId)
    ME-->>RT: messages précédents
    RT->>ME: appendToHistory(threadId, message user)
    RT->>AG: runProductAgent([...history, message user])
    AG->>LLM: systemPrompt (01_policy) + messages
    LLM-->>AG: décide d'appeler kb_search { question }
    AG->>TL: kb_search({ question })
    TL->>RE: retrieveRelevantChunks(question, "default", 2)
    RE->>DB: similaritySearchWithScore(question, 2, filtre namespace)
    Note over RE,DB: la question est vectorisée avec le même modèle d'embeddings
    DB-->>RE: [Document, score] x 2
    RE-->>TL: { docs, confidence = meilleur score }
    TL-->>AG: { confidence, namespace, contexts [ source, chunkId, preview ] }
    AG->>LLM: résultat de l'outil
    LLM-->>AG: JSON { answer, citations } (providerStrategy + schéma Zod)
    AG-->>RT: { answer, citations }
    RT->>ME: appendToHistory(threadId, message assistant)
    RT-->>EX: res.json({ ok: true, threadId, answer, citations })
    EX-->>FE: HTTP 200
    FE->>FE: setThreadId, ajoute la bulle assistant
    FE-->>User: affiche la réponse et les badges source #chunkId

    Note over RT,FE: erreur : 400 { ok: false } (message vide) ou 500 { ok: false, message }
```

**À retenir en une ligne :**
- **Ingestion** : `POST /kb/upload` → `multer` → loader → splitter (800/150) → embeddings → `kb_chunks` dans Atlas.
- **Chat** : `POST /agent/chat` → `ensureThreadId` + `getHistory` → `createAgent` → `kb_search` (top 2 dans Atlas) → LLM → `{ answer, citations }` → `appendToHistory` → affichage avec citations.

## Prérequis MongoDB Atlas

L'index vectoriel **`kb_vector_index`** doit exister sur `kb_chunks` (champ `embedding`, 1536 dimensions) et déclarer **`namespace` comme champ de filtre**, sinon le filtre de `similaritySearchWithScore` ne fonctionne pas. Le code ne crée pas cet index.

## Points d'attention (constatés dans le code)

- `chunkId` repart de `0` à **chaque upload** : deux fichiers peuvent avoir des `chunkId` identiques (la clé réelle est `source` + `chunkId`).
- Les fichiers reçus restent dans `uploads/` (aucune suppression après ingestion).
- Pas de seuil de confiance dans le code : « je ne sais pas » dépend uniquement du prompt.
- `multer` : la limite `fieldSize: 10 * 1021 * 1024` limite les champs texte, pas la taille du fichier (`fileSize`).
- `kb_search` utilise toujours le namespace `"default"` et `k = 2`.
- `app.use(cors({ origin: "*" }))` : à restreindre en production.
