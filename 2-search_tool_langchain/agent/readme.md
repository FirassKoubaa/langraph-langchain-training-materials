# Agent de recherche — cheatsheet LangChain.js

## L’idée à retenir

L’agent reçoit une question et choisit entre deux façons de répondre :

- **direct** : le LLM répond à partir de la question, sans recherche web ;
- **web** : l’application cherche des pages, en extrait le texte, demande au LLM de les résumer, puis formule une réponse avec leurs URL.

Le choix est fait par des règles simples dans le code, **pas par le LLM**. LangChain orchestre ensuite les étapes avec des *runnables*.

## Vue d’ensemble du workflow

```mermaid
flowchart TD
    U["POST /search<br/>{ q }"] --> E["Express : search_lcel.ts"]
    E --> V["Zod : valider SearchInput"]
    V --> R["routerStep<br/>valide q et choisit mode"]
    R --> B{"RunnableBranch<br/>mode ?"}
    B -->|"direct"| D["directPath<br/>LLM.invoke(messages)"]
    B -->|"web"| W["webPath"]
    W --> S["webSearchStep<br/>Tavily → résultats"]
    S --> O["openAndSummarizeStep<br/>ouvrir et résumer les pages"]
    O --> C["ComposeStep<br/>LLM répond avec les résumés"]
    D --> F["finalValidateAndPolish"]
    C --> F
    F --> J["Réponse JSON<br/>{ answer, sources }"]
```

Le chemin web ouvre et résume les résultats en parallèle. Si l’ouverture ou le résumé d’une page échoue, `Promise.allSettled()` permet de conserver les autres résultats. Si aucun résumé exploitable n’est disponible, le pipeline peut utiliser les extraits de recherche ou répondre directement avec le LLM.

## Les couches, dans l’ordre

### 1. Choisir et créer le modèle — `src/shared/models.ts`

`getChatModel()` centralise la création du modèle. Selon `MODEL_PROVIDER`, il construit un `ChatOpenAI`, `ChatGoogleGenerativeAI` ou `ChatGroq`. Les identifiants et noms de modèles viennent de `src/shared/env.ts`.

```ts
const model = getChatModel({ temperature: 0.2 });
const response = await model.invoke([
  new SystemMessage("Les consignes"),
  new HumanMessage("La question ou le texte"),
]);
```

À retenir : **`invoke()` envoie une entrée au modèle et attend sa réponse**. `SystemMessage` donne les consignes ; `HumanMessage` contient la demande ou le contenu à traiter.

### 2. Les fonctions utilitaires — `src/utils/`

Ces fonctions font le travail concret autour du modèle :

| Fonction | Rôle | Forme simplifiée |
|---|---|---|
| `webSearch(q)` | Envoie une question à Tavily et normalise les résultats (`title`, `url`, `snippet`). | `await webSearch("sujet récent")` |
| `openUrl(url)` | Récupère une page, convertit le HTML en texte, nettoie et limite son contenu. | `await openUrl(url)` → `{ url, content }` |
| `summarize(text)` | Demande au LLM un résumé du texte fourni. | `await summarize(content)` → `{ summary }` |

Ce ne sont pas des « outils LangChain » déclarés avec `tool()` : ce sont des fonctions TypeScript appelées par les étapes LCEL.

### 3. Les contrats de données — `src/utils/schemas.ts` et `src/search_tool/types.ts`

Les schémas **Zod** vérifient les données aux frontières et entre les étapes : par exemple, une question doit faire au moins 5 caractères, une URL doit être valide et une réponse doit contenir un texte non vide.

`candidate` est le format interne commun aux deux chemins :

```ts
{
  answer: string;
  sources: string[];
  mode: "web" | "direct";
}
```

Il permet aux pipelines de produire une réponse avec une structure cohérente, quelle que soit la route choisie.

### 4. Décider du chemin — `src/search_tool/routeStrategy.ts`

`routeStrategy(q)` renvoie `"web"` si la question est longue, mentionne une année récente ou correspond à certains motifs (par exemple `latest`, `price`, `top 10`, `compare`). Sinon, elle renvoie `"direct"`.

`searchInputTriggered` valide `{ q }`, applique cette règle et ajoute le mode : `{ q, mode }`. `routerStep` adapte cette fonction à LangChain avec `RunnableLambda`.

### 5. Exécuter le chemin choisi — les pipelines

- **`directPipeline.ts`** : `directPath` envoie la question directement au LLM et renvoie un `candidate` sans sources.
- **`webPipeline.ts`** : `webSearchStep` cherche les résultats ; `openAndSummarizeStep` ouvre et résume les pages ; `ComposeStep` demande au LLM de répondre à partir des résumés et rassemble les URL des sources.

Chaque étape LCEL est construite avec `RunnableLambda.from(...)`. Cela transforme une fonction — souvent asynchrone — en runnable composable.

### 6. Assembler et valider — `searchChain.ts`

Les deux principaux outils de composition LCEL utilisés ici :

- **`RunnableBranch`** choisit un runnable selon une condition ;
- **`RunnableSequence`** exécute une suite d’étapes dans l’ordre.

```ts
const chain = RunnableSequence.from([
  routerStep,
  branch,                    // webPath ou directPath
  finalValidateAndPolish,
]);

const result = await chain.invoke({ q: "..." });
```

`finalValidateAndPolish` vérifie la réponse avec `SearchAnswerSchema` et tente une réparation par le LLM si elle ne respecte pas le schéma.

> **Différence à noter :** le `candidate` interne contient `mode`, mais le schéma final `SearchAnswerSchema` ne contient que `answer` et `sources`. La réponse HTTP finale ne renvoie donc pas `mode`.

### 7. Exposer la chaîne en HTTP — `src/routes/search_lcel.ts` et `src/index.ts`

`search_lcel.ts` définit `POST /` sur le routeur de recherche : valide le corps JSON, appelle `runSearch()` et renvoie le résultat. `index.ts` configure Express, JSON et CORS, puis monte ce routeur sous `/search`.

La requête attendue est de la forme :

```json
{ "q": "Quelle est la dernière version de ... ?" }
```

La réponse réussie contient `answer` et `sources`.

## LCEL en une phrase

**LCEL (LangChain Expression Language)** sert à composer des opérations LangChain sous forme de runnables : `RunnableLambda` adapte une fonction, `RunnableBranch` choisit une branche et `RunnableSequence` enchaîne les étapes ; `invoke()` lance l’ensemble.

## Focus LangChain — comment les runnables s'emboîtent

Cette section isole la partie **LCEL** : on oublie Express, Zod et le front pour ne garder que la composition des runnables.

### Règle d'or

> Un **Runnable** est une brique qui a une méthode `invoke(entrée) → sortie`. **La sortie d'une étape devient l'entrée de la suivante.** Un `RunnableSequence` et un `RunnableBranch` sont eux-mêmes des runnables : on peut donc les **emboîter** les uns dans les autres.

Il n'existe pas de classe « RunnableChain » : `searchChain` est simplement un `RunnableSequence` (le mot *chain* désigne ici le rôle de l'objet, pas une classe).

### Les 3 briques utilisées

| Brique | Ce qu'elle fait | Où dans le code |
|---|---|---|
| `RunnableLambda.from(fn)` | Transforme une fonction (souvent `async`) en runnable. | `routerStep`, `webSearchStep`, `openAndSummarizeStep`, `ComposeStep`, `directPath`, `finalValidateAndPolish` |
| `RunnableSequence.from([a, b, c])` | Exécute `a`, puis `b` avec la sortie de `a`, puis `c` avec la sortie de `b`. | `searchChain` (3 étapes) et `webPath` (3 étapes) |
| `RunnableBranch.from([[condition, runnable], défaut])` | Teste les conditions dans l'ordre ; exécute le runnable de la première vraie, sinon le **défaut**. | `branch` : `mode === "web"` → `webPath`, sinon `directPath` |

### Diagramme 1 — l'emboîtement (à retenir en premier)

Chaque cadre est un runnable. Lecture : le grand cadre `searchChain` contient 3 étapes ; l'étape 2 est un `RunnableBranch` qui contient lui-même un `RunnableSequence` (`webPath`). Les libellés sur les flèches sont la **forme des données** qui circulent.

```mermaid
flowchart TD
    IN(["searchChain.invoke({ q })"])

    subgraph SEQ["searchChain = RunnableSequence.from([ routerStep, branch, finalValidateAndPolish ])"]
        S1["ETAPE 1 : routerStep<br/>RunnableLambda<br/>valide q puis ajoute mode"]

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

### Diagramme 2 — la hiérarchie des classes

Tout hérite de `Runnable` : c'est ce qui permet l'emboîtement. Un `RunnableSequence` ou un `RunnableBranch` **contient** d'autres runnables (y compris d'autres séquences ou branches).

```mermaid
classDiagram
    class Runnable {
        +invoke(input) output
    }
    class RunnableLambda {
        +from(fn)
        enveloppe une fonction
    }
    class RunnableSequence {
        +from(steps)
        etape N+1 recoit la sortie de l etape N
    }
    class RunnableBranch {
        +from(conditions et defaut)
        choisit un seul runnable
    }

    Runnable <|-- RunnableLambda
    Runnable <|-- RunnableSequence
    Runnable <|-- RunnableBranch
    RunnableSequence o-- Runnable : contient N etapes
    RunnableBranch o-- Runnable : contient N chemins
```

### Diagramme 3 — la même chose comme « machine à états » (qui passe quand)

Ce schéma montre le **parcours d'une requête** dans l'arbre de runnables, avec le runnable responsable de chaque étape.

```mermaid
stateDiagram-v2
    [*] --> routerStep : invoke q
    routerStep --> Branch : q et mode

    state Branch {
        [*] --> Test
        Test --> directPath : mode = direct (defaut)
        Test --> webPath : mode = web
        directPath --> [*]

        state webPath {
            [*] --> webSearchStep
            webSearchStep --> openAndSummarizeStep : results
            openAndSummarizeStep --> ComposeStep : pageSummaries
            ComposeStep --> [*]
        }
        webPath --> [*]
    }

    Branch --> finalValidateAndPolish : candidate
    finalValidateAndPolish --> [*] : answer et sources
```

### Les formes de données, étape par étape

| Étape (runnable) | Entrée | Sortie |
|---|---|---|
| `routerStep` | `{ q }` | `{ q, mode }` |
| `branch` → `directPath` | `{ q, mode }` | `candidate { answer, sources: [], mode: "direct" }` |
| `branch` → `webPath` : `webSearchStep` | `{ q, mode }` | `{ q, mode, results }` |
| `webPath` : `openAndSummarizeStep` | `{ q, mode, results }` | `{ q, mode, results, pageSummaries, fallback }` |
| `webPath` : `ComposeStep` | `{ q, pageSummaries, mode, fallback }` | `candidate { answer, sources: urls, mode: "web" }` |
| `finalValidateAndPolish` | `candidate` | `{ answer, sources }` |

Remarques utiles :
- Les étapes de `webPath` font `return { ...input, ... }` : elles **enrichissent** l'objet reçu au lieu de le remplacer, d'où des entrées de plus en plus complètes.
- `directPath` et `webPath` doivent produire le **même type** (`candidate`) : c'est ce qui permet à l'étape 3 de ne pas savoir quel chemin a été pris.
- `RunnableBranch.from<{ q; mode }, any>` : seule la **première condition** est écrite ; le dernier élément du tableau (`directPath`) n'a pas de condition, c'est le chemin par défaut.

### Le code, en 10 lignes

```ts
const branch = RunnableBranch.from([
  [(input) => input.mode === "web", webPath], // [condition, runnable]
  directPath,                                  // défaut
]);

export const searchChain = RunnableSequence.from([
  routerStep,              // { q }            -> { q, mode }
  branch,                  // { q, mode }      -> candidate
  finalValidateAndPolish,  // candidate        -> { answer, sources }
]);

await searchChain.invoke({ q: "latest iPhone price" });
```

> Nuance : le commentaire « LCEL means LangChain External Lookup » dans `routeStrategy.ts` est inexact. **LCEL = LangChain Expression Language.**

## Chronologie d'appel — du clic dans le front jusqu'à la réponse

Lecture de haut en bas : chaque flèche est un appel, dans l'ordre exact d'exécution. Le front (Next.js) ne fait qu'un `fetch` vers la route Express ; tout le reste se passe dans l'agent.

```mermaid
sequenceDiagram
    autonumber
    actor User as Utilisateur
    participant FE as Front Next.js<br/>client/src/app/page.tsx
    participant EX as Express<br/>src/index.ts
    participant RT as Route<br/>routes/search_lcel.ts
    participant CH as searchChain<br/>search_tool/searchChain.ts
    participant RS as routerStep<br/>routeStrategy.ts
    participant BR as RunnableBranch
    participant WP as webPath<br/>webPipeline.ts
    participant DP as directPath<br/>directPipeline.ts
    participant UT as utils<br/>webSearch / openUrl / summarize
    participant LLM as getChatModel()<br/>shared/models.ts
    participant FV as finalValidateAndPolish<br/>finalValidate.ts

    User->>FE: tape la question et clique Send
    FE->>FE: runSearch(prompt) : ajoute le message user, loading = true
    FE->>EX: fetch POST API_URL/search<br/>body JSON { q }
    Note over EX: dotenv, cors(ALLOWED_ORIGIN), express.json()
    EX->>RT: app.use("/search", searchRouter)
    RT->>RT: SearchInputSchema.parse(req.body) (Zod)
    RT->>CH: runSearch(input) puis searchChain.invoke(input)

    Note over CH: RunnableSequence = routerStep, branch, finalValidateAndPolish

    CH->>RS: étape 1 : routerStep({ q })
    RS->>RS: routeStrategy(q) : longueur, année récente, motifs regex
    RS-->>CH: { q, mode: "web" ou "direct" }

    CH->>BR: étape 2 : branch.invoke({ q, mode })

    alt mode = "direct" (question simple)
        BR->>DP: directPath({ q, mode })
        DP->>LLM: getChatModel() puis model.invoke(System + Human)
        LLM-->>DP: texte de la réponse
        DP-->>BR: candidate { answer, sources: [], mode: "direct" }
    else mode = "web" (info récente, comparaison, prix...)
        BR->>WP: webPath({ q, mode })
        Note over WP: RunnableSequence = webSearchStep, openAndSummarizeStep, ComposeStep
        WP->>UT: webSearchStep : webSearch(q) (Tavily)
        UT-->>WP: results [ title, url, snippet ]
        WP->>UT: openAndSummarizeStep : top 5, Promise.allSettled
        loop pour chaque page (en parallèle)
            UT->>UT: openUrl(url) : HTML vers texte nettoyé
            UT->>LLM: summarize(content) : résumé par le LLM
            LLM-->>UT: summary
        end
        UT-->>WP: pageSummaries [ url, summary ] (fallback snippets si tout échoue)
        WP->>LLM: ComposeStep : model.invoke(question + résumés)
        LLM-->>WP: texte de la réponse
        WP-->>BR: candidate { answer, sources: urls, mode: "web" }
    end

    BR-->>CH: candidate
    CH->>FV: étape 3 : finalValidateAndPolish(candidate)
    FV->>FV: SearchAnswerSchema.safeParse({ answer, sources })
    opt validation Zod échoue
        FV->>LLM: repairSearchAns() : le LLM corrige le JSON
        LLM-->>FV: JSON corrigé, puis nouvelle validation
    end
    FV-->>CH: { answer, sources }
    CH-->>RT: résultat final
    RT-->>EX: res.status(200).json(result)
    EX-->>FE: réponse HTTP 200 { answer, sources }
    FE->>FE: setChat(assistant: answer, sources, temps), loading = false
    FE-->>User: affiche la réponse et les liens sources

    Note over RT,FE: en cas d'erreur : 400 { error }, le front affiche "something went wrong"
```

**À retenir en une ligne :** `page.tsx` → `POST /search` → `searchRouter` → `runSearch` → `routerStep` → `RunnableBranch` (`directPath` ou `webPath`) → `finalValidateAndPolish` → JSON `{ answer, sources }` → affichage dans le chat.
