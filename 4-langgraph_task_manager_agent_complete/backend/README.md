# Agent de gestion de tâches — cheatsheet LangGraph.js

## L'idée à retenir

L'utilisateur donne un objectif (« organiser un voyage », « préparer un lancement »...). L'agent :

1. **valide** l'entrée ;
2. demande au LLM de **planifier** 3 à 5 étapes ;
3. **s'arrête** et demande à l'humain d'approuver ou rejeter le plan (*human-in-the-loop*) ;
4. si approuvé, **exécute** le plan (le LLM produit une note par étape) ;
5. **finalise** le résultat (`done` ou `cancelled`).

Contrairement au projet LCEL (`2-search_tool_langchain`), l'orchestration n'est pas une chaîne linéaire de runnables : c'est un **graphe d'états LangGraph** (`StateGraph`) avec une **branche conditionnelle**, un **point d'interruption** et un **checkpointer** qui permet de reprendre l'exécution plus tard.

## Vue d'ensemble du workflow

```mermaid
flowchart TD
    S([START]) --> V["validate<br/>nettoie et tronque l'input"]
    V --> P["plan<br/>LLM : 3 à 5 étapes (JSON structuré)"]
    P --> A["approve<br/>interrupt() : pause du graphe"]
    A --> C{"approved ?"}
    C -->|"true"| X["execute<br/>LLM : une note par étape"]
    C -->|"false"| F["finalize"]
    X --> F
    F --> E([END])
```

Le graphe est **exécuté en deux requêtes HTTP** : la première va jusqu'à `approve` et se met en pause ; la seconde reprend le même `thread_id` avec la décision de l'utilisateur.

## Les couches, dans l'ordre

### 1. Configuration — `src/utils/env.ts`

Charge `.env` avec `dotenv` et valide les variables avec **Zod** : `OPENAI_API_KEY` (obligatoire), `OPENAI_MODEL` (défaut `gpt-4o-mini`) et `PORT`. L'objet exporté `env` est figé (`Object.freeze`).

### 2. Le state — `src/graph/types.ts`

> **GRAPH = STATE + NODES + EDGES.** Le *state* est un sac de champs que chaque nœud peut lire et mettre à jour.

```ts
{
  input: string;                          // objectif de l'utilisateur
  steps?: string[];                       // plan généré
  approved?: boolean;                     // décision humaine
  results?: { step: string; note: string }[];
  status?: "planned" | "done" | "cancelled";
  message?: string;
}
```

`makeInitialState(input)` crée `{ input, status: "planned" }`. Dans `graph.ts`, le même état est déclaré côté LangGraph avec `Annotation.Root({...})`.

Chaque nœud **retourne uniquement les champs qu'il modifie** (`Partial<State>`) : LangGraph fusionne ce retour dans le state.

### 3. Les nœuds — `src/graph/nodes/`

| Nœud | Fichier | Rôle |
|---|---|---|
| `validate` | `01_validate.ts` | `trim()` de l'input ; vide → `status: "cancelled"` ; tronque à 300 caractères. |
| `plan` | `02_plan.ts` | `ChatOpenAI.withStructuredOutput(PlanSchema)` : le LLM renvoie `{ steps }` (1 à 10 étapes, gardées à 5 max). Ignoré si `cancelled`. |
| `approve` | `03_approve.ts` | Appelle `interrupt({ type: "approval_request", steps })` : **le graphe se met en pause**. À la reprise, lit `{ approve }` et écrit `approved`. Sans étapes, approuve automatiquement. |
| `execute` | `04_execute.ts` | Si `approved`, le LLM renvoie `{ notes: string[] }` (`NotesSchema`) ; associe chaque étape à sa note dans `results`, puis `status: "done"`. |
| `finalize` | `05_finalize.ts` | Calcule le `status` final (`cancelled` si rejeté, sinon `done`) et un `message` lisible. |

Les nœuds `plan` et `execute` utilisent `withStructuredOutput(schemaZod)` : la sortie du LLM est **forcée et validée** selon un schéma Zod.

### 4. Assembler le graphe — `src/graph/graph.ts`

```ts
builder.addEdge(START, "validate");
builder.addEdge("validate", "plan");
builder.addEdge("plan", "approve");
builder.addConditionalEdges("approve", (s) => (s.approved ? "execute" : "finalize"));
builder.addEdge("execute", "finalize");
builder.addEdge("finalize", END);

const graph = builder.compile({ checkpointer: new MemorySaver() });
```

- `addEdge` : transition fixe ;
- `addConditionalEdges` : la fonction lit le state et renvoie le **nom du prochain nœud** ;
- `MemorySaver` : sauvegarde le state après chaque nœud, par `thread_id`. C'est ce qui permet la reprise après `interrupt`. Le stockage est **en mémoire** : tout est perdu au redémarrage du serveur.

### 5. Les deux fonctions d'entrée — `src/graph/graph.ts`

**`startAgentRun(input)`**
1. génère un `threadId` (`createThreadId()`) ;
2. `graph.invoke(makeInitialState(input), { configurable: { thread_id } })` ;
3. si le résultat contient `__interrupt__`, retourne `{ interrupt: { threadId, steps } }` (le plan à valider) ;
4. sinon retourne `{ final: State }`.

**`resumeAgentRun({ threadId, approve })`**
1. `graph.invoke(new Command({ resume: { approve } }), { configurable: { thread_id } })` ;
2. LangGraph reprend le thread, la valeur `{ approve }` devient le retour de `interrupt()` dans `approveNode` ;
3. le graphe continue vers `execute` ou `finalize` et retourne le `State` final.

> À noter : à la reprise, `approveNode` est **rejoué depuis son début** (comportement de `interrupt`), mais `validate` et `plan` ne sont pas réexécutés grâce au checkpoint.

### 6. Exposer en HTTP — `src/routes/graph.ts` et `src/index.ts`

`index.ts` configure `express.json()`, CORS (origine `http://localhost:3000`) et monte le routeur sous `/agent`.

| Route | Corps validé (Zod) | Réponse |
|---|---|---|
| `POST /agent` | `{ input: string }` | `{ status: "ok", data: { kind: "needs_approval", interrupt: { threadId, steps, prompt } } }` ou `{ kind: "final", final }` |
| `POST /agent/approve` | `{ threadId: string, approve: boolean }` | `{ status: "ok", data: { kind: "final", final } }` |

Erreurs : `400` si le corps est invalide, `500` pour une erreur interne, avec `{ status: "error", error }`.

### 7. Ce que fait le front (rappel)

`client/src/lib/api.ts` expose `startAgent(input)` (`POST /agent`) et `approveAgent(threadId, approve)` (`POST /agent/approve`). `page.tsx` mémorise le `threadId`, affiche le plan pour validation, puis le résultat final.

## LangGraph en une phrase

**LangGraph** modélise un agent comme un graphe : un *state* partagé, des *nœuds* qui le modifient, des *arêtes* (fixes ou conditionnelles) qui définissent l'ordre, un *checkpointer* qui sauvegarde l'état par `thread_id`, et `interrupt()` + `Command({ resume })` pour mettre en pause et reprendre avec une décision humaine.

## Focus LangGraph — et la part de LangChain à l'intérieur

Cette section isole le **moteur** : on oublie Express, Zod HTTP et le front pour ne garder que le graphe, ce que LangGraph apporte, et l'endroit précis où LangChain intervient.

### Règle d'or

> **GRAPH = STATE + NODES + EDGES.**
> - **State** : un objet partagé (`input`, `steps`, `approved`, `results`, `status`, `message`).
> - **Node** : une fonction `(state) → Partial<State>` ; elle ne renvoie **que ce qu'elle modifie**.
> - **Edge** : qui s'exécute après qui, fixe (`addEdge`) ou décidée par une fonction (`addConditionalEdges`).
> - **Checkpointer** : sauvegarde le state après chaque nœud, par `thread_id` ; c'est ce qui rend la **pause** et la **reprise** possibles.

Côté LangGraph, un champ déclaré avec `Annotation<T>` sans *reducer* est en « dernière écriture gagnante » : la valeur retournée par un nœud **remplace** l'ancienne, et les champs non retournés restent inchangés.

### Qui fait quoi : LangGraph ou LangChain ?

| Rôle | Bibliothèque | Où dans le code |
|---|---|---|
| Déclarer le state | **LangGraph** : `Annotation.Root({...})` | `graph.ts` |
| Nœuds, arêtes, branche conditionnelle | **LangGraph** : `StateGraph`, `addNode`, `addEdge`, `addConditionalEdges`, `START`, `END` | `graph.ts` |
| Sauvegarde, pause, reprise | **LangGraph** : `MemorySaver`, `interrupt`, `Command({ resume })` | `graph.ts`, `03_approve.ts` |
| Appeler le LLM | **LangChain** : `ChatOpenAI` (`@langchain/openai`) | `02_plan.ts`, `04_execute.ts` |
| Forcer une sortie JSON typée | **LangChain** : `model.withStructuredOutput(schemaZod)` | `02_plan.ts` (`PlanSchema`), `04_execute.ts` (`NotesSchema`) |
| Messages envoyés au modèle | **LangChain** : `[{ role: "system" }, { role: "human" }]` | `02_plan.ts`, `04_execute.ts` |

LangChain n'apparaît donc que **dans 2 nœuds sur 5** (`plan`, `execute`). Il n'y a **aucun** `RunnableSequence`, `RunnableBranch` ni `RunnableLambda` ici : ce sont les **nœuds et arêtes LangGraph** qui jouent ce rôle d'orchestration.

### Diagramme 1 — le graphe (à retenir en premier)

Trait plein = arête fixe (`addEdge`). Trait pointillé = arête **conditionnelle** ou lien avec le checkpointer. Bleu = nœud qui appelle LangChain. Gris = nœud en TypeScript pur.

```mermaid
flowchart TD
    S([START]) --> V

    subgraph SG["StateGraph : GRAPH = STATE + NODES + EDGES"]
        V["validate<br/>TypeScript pur<br/>trim, tronque a 300 car."]
        P["plan<br/>LangChain : ChatOpenAI<br/>withStructuredOutput PlanSchema"]
        A["approve<br/>interrupt : PAUSE du graphe"]
        C{"fonction de routage<br/>s.approved ?"}
        X["execute<br/>LangChain : ChatOpenAI<br/>withStructuredOutput NotesSchema"]
        F["finalize<br/>TypeScript pur<br/>status final et message"]

        V -->|"addEdge"| P
        P -->|"addEdge"| A
        A -.->|"addConditionalEdges"| C
        C -->|"true"| X
        C -->|"false"| F
        X -->|"addEdge"| F
    end

    F --> E([END])

    CP[("MemorySaver<br/>checkpoint apres chaque noeud<br/>cle : thread_id")]
    A -.->|"state sauvegarde avant la pause"| CP
    CP -.->|"Command resume : reprise"| A

    classDef lc fill:#e3f2fd,stroke:#1e88e5,color:#0d47a1
    classDef ts fill:#f5f5f5,stroke:#9e9e9e,color:#424242
    classDef pause fill:#fff3e0,stroke:#fb8c00,color:#e65100
    class P,X lc
    class V,F ts
    class A,CP pause
```

### Diagramme 2 — la vie d'un run en deux appels

Le graphe est invoqué **deux fois** avec le même `thread_id`. Entre les deux, il est **figé dans le checkpointer**.

```mermaid
stateDiagram-v2
    [*] --> Appel1 : POST /agent puis startAgentRun
    state Appel1 {
        [*] --> validate
        validate --> plan
        plan --> approve
        approve --> [*] : interrupt
    }
    Appel1 --> EnPause : result contient __interrupt__
    EnPause --> Appel2 : POST /agent/approve puis Command resume
    state Appel2 {
        [*] --> approve_rejoue
        approve_rejoue --> execute : approved true
        approve_rejoue --> finalize : approved false
        execute --> finalize
        finalize --> [*]
    }
    Appel2 --> [*] : State final
```

`approve_rejoue` : à la reprise, `approveNode` est **relancé depuis son début**, mais cette fois `interrupt()` **retourne** la décision `{ approve }` au lieu de mettre en pause. `validate` et `plan` ne sont **pas** rejoués : leur résultat vient du checkpoint.

### Diagramme 3 — l'intérieur d'un nœud LangChain (`plan`)

Un nœud LangChain, c'est une fonction LangGraph qui **appelle un modèle** puis **retourne un morceau de state**. `execute` suit le même schéma avec `NotesSchema`.

```mermaid
flowchart LR
    IN["state.input"] --> I
    M["ChatOpenAI<br/>env.OPENAI_MODEL<br/>temperature 0.2"] --> W["withStructuredOutput<br/>PlanSchema Zod<br/>steps : 1 a 10"]
    W --> I["structured.invoke<br/>system + human"]
    I --> R["plan.steps<br/>deja valide par Zod"]
    R --> T["takeFirstN 5"]
    T --> O(["retourne steps et status planned<br/>Partial du State"])
    O -.->|"LangGraph fusionne dans le state"| ST[("STATE")]

    classDef lc fill:#e3f2fd,stroke:#1e88e5,color:#0d47a1
    class M,W,I lc
```

### Ce que chaque nœud écrit dans le state

| Après le nœud | `input` | `steps` | `approved` | `results` | `status` | `message` |
|---|---|---|---|---|---|---|
| départ (`makeInitialState`) | saisie brute | | | | `planned` | |
| `validate` | nettoyé (≤ 300 car.) | | | | `cancelled` si vide | message d'erreur si vide |
| `plan` | | 1 à 5 étapes | | | `planned` | |
| `approve` | | | `true` ou `false` | | | |
| `execute` | | | | `[{ step, note }]` | `done` | `Executed N step(s)` |
| `finalize` | | recopié | | recopié | `done` ou `cancelled` | message lisible |

Si `validate` annule (entrée vide), `plan` et `approve` renvoient `{}` : le state passe tel quel, `approved` reste `undefined`, la branche conditionnelle part vers `finalize`.

### Comparaison avec le projet LCEL (`2-search_tool_langchain`)

| | LCEL (projet 2) | LangGraph (projet 4) |
|---|---|---|
| Brique de base | `Runnable` (`RunnableLambda`) | **nœud** (fonction sur le state) |
| Enchaîner | `RunnableSequence.from([...])` | `addEdge(a, b)` |
| Choisir un chemin | `RunnableBranch` | `addConditionalEdges(nœud, fonction)` |
| Données entre étapes | la **sortie** de l'étape N est l'**entrée** de N+1 | un **state partagé** que chaque nœud met à jour |
| Pause / reprise | impossible | `interrupt` + `MemorySaver` + `Command({ resume })` |
| Exécution | un seul `invoke`, linéaire | plusieurs `invoke` sur le même `thread_id` |

### Le code, en 15 lignes

```ts
const builder = new StateGraph(StateAnn)              // StateAnn = Annotation.Root({...})
  .addNode("validate", ValidateNode)
  .addNode("plan", PlanNode)                          // LangChain : withStructuredOutput
  .addNode("approve", approveNode)                    // interrupt : pause
  .addNode("execute", executeNode)                    // LangChain : withStructuredOutput
  .addNode("finalize", finalizeNode);

builder.addEdge(START, "validate");
builder.addEdge("validate", "plan");
builder.addEdge("plan", "approve");
builder.addConditionalEdges("approve", (s) => (s.approved ? "execute" : "finalize"));
builder.addEdge("execute", "finalize");
builder.addEdge("finalize", END);

const graph = builder.compile({ checkpointer: new MemorySaver() });

await graph.invoke(makeInitialState(input), { configurable: { thread_id } });   // appel 1 : s'arrête à approve
await graph.invoke(new Command({ resume: { approve } }), { configurable: { thread_id } }); // appel 2 : reprend
```

> **À vérifier :** `approveNode` lit `interrupt` depuis son 2ᵉ argument (`context?.interrupt`). Dans la documentation LangGraph.js, `interrupt` est plutôt une fonction **importée** de `@langchain/langgraph`. Si la pause ne se déclenche pas à l'exécution, c'est le premier endroit à contrôler.

## Chronologie d'appel — du clic dans le front jusqu'au résultat final

Lecture de haut en bas : chaque flèche est un appel, dans l'ordre exact d'exécution. Le flux se fait en **deux appels HTTP** : démarrage puis approbation.

```mermaid
sequenceDiagram
    autonumber
    actor User as Utilisateur
    participant FE as Front Next.js<br/>page.tsx + lib/api.ts
    participant EX as Express<br/>src/index.ts
    participant RT as Route<br/>routes/graph.ts
    participant GR as graph.ts<br/>startAgentRun / resumeAgentRun
    participant CP as MemorySaver<br/>checkpointer
    participant VA as validate<br/>01_validate.ts
    participant PL as plan<br/>02_plan.ts
    participant AP as approve<br/>03_approve.ts
    participant EXE as execute<br/>04_execute.ts
    participant FI as finalize<br/>05_finalize.ts
    participant LLM as ChatOpenAI<br/>withStructuredOutput

    rect rgb(235, 245, 255)
    Note over User,FI: PHASE 1 - démarrage et planification
    User->>FE: saisit un objectif et clique Start
    FE->>FE: handleAgentStart(input) : loading = true
    FE->>EX: startAgent(input) : fetch POST /agent<br/>body JSON { input }
    Note over EX: express.json(), cors(localhost:3000)
    EX->>RT: app.use("/agent", AgentRouter)
    RT->>RT: StartSchema.safeParse(req.body) (Zod)
    RT->>GR: startAgentRun(input)
    GR->>GR: createThreadId() puis makeInitialState(input)
    GR->>VA: graph.invoke(state, thread_id) : START vers validate
    VA-->>CP: input nettoyé (trim, max 300 car.)
    VA->>PL: arête validate vers plan
    PL->>LLM: PlanSchema : "plan 3-5 étapes pour input"
    LLM-->>PL: { steps }
    PL-->>CP: steps, status = planned
    PL->>AP: arête plan vers approve
    AP->>AP: interrupt({ type: approval_request, steps })
    AP-->>CP: sauvegarde du state, graphe en PAUSE
    CP-->>GR: résultat avec __interrupt__
    GR-->>RT: { interrupt: { threadId, steps } }
    RT-->>EX: res.json(kind = needs_approval, threadId, steps, prompt)
    EX-->>FE: HTTP 200
    FE->>FE: setThreadId, setInterrupt(plan)
    FE-->>User: affiche le plan avec boutons Approve / Reject
    end

    rect rgb(240, 255, 240)
    Note over User,FI: PHASE 2 - décision humaine et reprise
    User->>FE: clique Approve ou Reject
    FE->>EX: approveAgent(threadId, approve) : fetch POST /agent/approve<br/>body JSON { threadId, approve }
    EX->>RT: AgentRouter
    RT->>RT: ApproveSchema.safeParse(req.body) (Zod)
    RT->>GR: resumeAgentRun({ threadId, approve })
    GR->>CP: graph.invoke(new Command({ resume: { approve } }), thread_id)
    CP->>AP: reprise du thread : interrupt() retourne { approve }
    AP-->>CP: approved = true ou false

    alt approved = true
        AP->>EXE: arête conditionnelle vers execute
        EXE->>LLM: NotesSchema : "une note par étape"
        LLM-->>EXE: { notes }
        EXE-->>CP: results [ step, note ], status = done
        EXE->>FI: arête execute vers finalize
    else approved = false
        AP->>FI: arête conditionnelle directe vers finalize
    end

    FI->>FI: calcule status final (done ou cancelled) et message
    FI-->>CP: state final puis END
    CP-->>GR: State final
    GR-->>RT: State
    RT-->>EX: res.json(kind = final, final)
    EX-->>FE: HTTP 200 { status: ok, data }
    FE->>FE: setInterrupt(null), setFinal(final), loading = false
    FE-->>User: affiche résultats par étape ou message d'annulation
    end

    Note over RT,FE: erreur : 400 (corps invalide) ou 500 { status: error, error }, le front affiche status = cancelled
```

**À retenir en une ligne :** `POST /agent` → `startAgentRun` → `validate` → `plan` (LLM) → `approve` (`interrupt`, pause) → réponse `needs_approval` → l'utilisateur décide → `POST /agent/approve` → `resumeAgentRun` (`Command resume`) → `execute` (LLM) ou directement `finalize` → `{ status, message, steps, results }` affiché dans le chat.
