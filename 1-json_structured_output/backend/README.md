# Sortie JSON structurée avec LangChain.js — cheatsheet backend

## L'idée à retenir

L'utilisateur pose une question libre. Le backend demande au LLM de la **résumer pour un débutant** et de renvoyer **uniquement un objet JSON conforme à un schéma Zod** :

```json
{ "summary": "court paragraphe", "confidence": 0.85 }
```

Le point clé est `model.withStructuredOutput(AskResultSchema)` : la sortie du LLM est **forcée et validée** par le schéma, ce qui évite de parser du texte libre à la main. Il n'y a ni outil, ni RAG, ni graphe : un seul appel LLM.

C'est la brique de base réutilisée dans les projets suivants (par exemple `withStructuredOutput(PlanSchema)` dans `4-langgraph_task_manager`).

## Vue d'ensemble

```mermaid
flowchart TD
    Q([query]) --> V{"query vide ?"}
    V -->|"oui"| E400["400<br/>Field 'query' is required"]
    V -->|"non"| A["askStructured(query)<br/>ask-core.ts"]
    A --> M["createChatModel()<br/>lc-model.ts : openai, gemini ou groq<br/>température 0"]
    M --> S["model.withStructuredOutput<br/>AskResultSchema (Zod)"]
    S --> L["LLM<br/>system + user"]
    L --> R(["{ summary, confidence }"])
```

## Les couches, dans l'ordre

### 1. Configuration — `src/env.ts`

`loadEnv()` appelle `dotenv.config()` **une seule fois par processus** (drapeau `loaded`). Variables utilisées : `PORT`, `PROVIDER` (`openai` | `gemini` | `groq`), `OPENAI_API_KEY`, `GOOGLE_API_KEY`, `GROQ_API_KEY`.

Pas de validation Zod de l'environnement ici (contrairement aux projets 3 à 5) : une variable manquante n'est détectée qu'à l'appel du modèle.

### 2. Le contrat de sortie — `src/schema.ts`

```ts
export const AskResultSchema = z.object({
  summary: z.string().min(1).max(1000),
  confidence: z.number().min(0).max(1),
});
export type AskResult = z.infer<typeof AskResultSchema>;
```

Un seul schéma sert à la fois de **consigne** pour le LLM, de **validation** à l'exécution et de **type TypeScript** (`z.infer`).

### 3. Choix du modèle — `src/lc-model.ts`

`createChatModel()` retourne `{ provider, model }`. Règle de sélection :

1. si `PROVIDER` est défini, c'est lui qui est utilisé ;
2. sinon, la **première clé disponible**, dans l'ordre OpenAI → Gemini → Groq ;
3. sinon, repli sur **Groq**.

| Fournisseur | Classe | Modèle |
|---|---|---|
| `openai` | `ChatOpenAI` | `gpt-4o-mini` |
| `gemini` | `ChatGoogleGenerativeAI` | `gemini-2.0-flash-lite` |
| `groq` | `ChatGroq` | `qwen/qwen3.8-27b` |

`temperature: 0` pour tous : réponses aussi déterministes que possible. Les clés API sont lues par les classes LangChain depuis `process.env` (elles ne sont pas passées explicitement).

### 4. La logique métier — `src/ask-core.ts`

`askStructured(query)` :
1. crée le modèle (`createChatModel()`) ;
2. prépare deux messages :
   - `system` : « You are a concise assistant. Return only the requested JSON. » ;
   - `user` : « Summarize for a beginner: "<query>" » + rappel des champs `summary` et `confidence` ;
3. `const structured = model.withStructuredOutput(AskResultSchema)` ;
4. `structured.invoke([system, user])` → renvoie directement un objet `AskResult` déjà validé.

> `confidence` est une **auto-évaluation du LLM**, pas une mesure objective (contrairement au RAG, où elle dérive des scores de similarité).

### 5. Exposer en HTTP — `src/server.ts`

`loadEnv()`, CORS limité à `http://localhost:3000` (méthodes `POST`, `GET`, `OPTIONS`, `DELETE`), `express.json()`, puis une seule route :

| Route | Corps | Réponse |
|---|---|---|
| `POST /ask` | `{ query: string }` | `200 { summary, confidence }` |

Erreurs : `400 { error: "Field 'query' is required" }` si `query` est absente ou vide ; `500 { error: "Failed to answer", details }` pour une erreur interne. Le serveur écoute sur `process.env.PORT`.

### 6. Ce que fait le front (rappel)

Le navigateur **n'appelle pas directement Express** : il passe par un proxy Next.js.

- `client/src/app/page.tsx` : formulaire, `fetch("/api/ask", { query })`, puis ajoute `{ summary, confidence }` en tête de la liste (confiance affichée avec 2 décimales).
- `client/src/app/api/ask/route.ts` : route Next.js qui relaie le corps vers `${NEXT_PUBLIC_BACKEND_URL}/ask` (défaut `http://localhost:5000`) et renvoie la réponse avec le même statut HTTP.

## Sortie structurée en une phrase

`withStructuredOutput(schemaZod)` transforme le LLM en **fonction typée** : on lui donne un schéma Zod, il renvoie un objet JSON valide et typé, sans parsing manuel.

## Chronologie d'appel — du clic dans le front jusqu'à la réponse

Lecture de haut en bas : chaque flèche est un appel, dans l'ordre exact d'exécution.

```mermaid
sequenceDiagram
    autonumber
    actor User as Utilisateur
    participant FE as Front Next.js<br/>page.tsx
    participant PX as Proxy Next.js<br/>api/ask/route.ts
    participant EX as Express<br/>server.ts
    participant AC as ask-core.ts<br/>askStructured
    participant CM as lc-model.ts<br/>createChatModel
    participant LLM as LLM<br/>openai, gemini ou groq

    User->>FE: saisit une question et clique Ask
    FE->>FE: handleQuerySubmit : loading = true
    FE->>PX: fetch POST /api/ask<br/>body JSON { query }
    PX->>EX: fetch POST /ask<br/>body JSON { query }
    Note over EX: cors(localhost:3000), express.json()
    EX->>EX: vérifie que query n'est pas vide (sinon 400)
    EX->>AC: askStructured(query)
    AC->>CM: createChatModel()
    CM->>CM: loadEnv() puis choix via PROVIDER ou clés API
    CM-->>AC: { provider, model } (température 0)
    AC->>AC: model.withStructuredOutput(AskResultSchema)
    AC->>LLM: invoke([system, user])
    Note over AC,LLM: le schéma Zod impose summary (1 à 1000 car.) et confidence (0 à 1)
    LLM-->>AC: objet { summary, confidence } validé
    AC-->>EX: AskResult
    EX-->>PX: res.status(200).json(out)
    PX-->>FE: NextResponse.json(data, même statut)
    FE->>FE: setAnswers([nouvelle réponse, ...anciennes]), loading = false
    FE-->>User: affiche le résumé et Confidence: 0.xx

    Note over EX,FE: erreur : 400 (query vide) ou 500 { error, details } - le front ne l'affiche pas (console.log seulement)
```

**À retenir en une ligne :** `POST /api/ask` (proxy Next.js) → `POST /ask` (Express) → `askStructured` → `createChatModel` → `withStructuredOutput(AskResultSchema)` → LLM → `{ summary, confidence }` affiché dans la liste des réponses.

## Points d'attention (constatés dans le code)

- La `query` est insérée telle quelle dans le prompt utilisateur : pas de limite de longueur ni de protection contre l'injection de prompt.
- Le front ignore les erreurs (simple `console.log`) : aucun message n'est montré à l'utilisateur.
- Si le proxy Next.js ne peut pas joindre Express, il renvoie `{ error }` avec un statut **200** (pas de `status` dans le `catch`).
- Le nom de modèle Groq `qwen/qwen3.8-27b` est codé en dur à deux endroits dans `lc-model.ts`.
- `PORT` n'a pas de valeur par défaut côté serveur : sans `.env`, `app.listen(undefined)` choisit un port aléatoire.
