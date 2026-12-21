# Visualiser l'agent dans LangSmith

Le port 5000 du backend Express n'est pas un serveur LangGraph compatible avec
Studio. Il expose les routes `/agent`, mais Studio attend l'API du serveur de
développement LangGraph.

## Visualiser le graphe dans LangSmith Studio

1. Dans [`src/graph/graph.ts`](./src/graph/graph.ts), exporte le graphe compilé :

   ```ts
   export const graph = builder.compile({
     checkpointer: checkPointer,
   });
   ```

2. Dans le dossier `backend`, crée un fichier `langgraph.json` :

   ```json
   {
     "node_version": "24",
     "graphs": {
       "task_manager": "./src/graph/graph.ts:graph"
     },
     "env": ".env"
   }
   ```

3. Ajoute ta clé LangSmith au fichier `.env` existant, sans retirer les
   variables Groq et `PORT` :

   ```env
   LANGSMITH_API_KEY=ta_cle_langsmith
   ```

   Crée la clé dans [LangSmith](https://smith.langchain.com/settings). Ne la
   partage pas et ne commite pas le fichier `.env`.

4. Dans PowerShell :

   ```powershell
   cd D:\trainings\GEN_IA_AGENTS_LANGGRAPH\labs_langchain_langraph\4-langgraph_task_manager_agent_complete\backend
   npm install --save-dev @langchain/langgraph-cli
   npx @langchain/langgraph-cli dev
   ```

   Ouvre ensuite l'URL **Studio UI** affichée dans le terminal, normalement :
   [LangSmith Studio — localhost:2024](https://smith.langchain.com/studio/?baseUrl=http://127.0.0.1:2024).

5. Dans Studio, teste avec un état comme :

   ```json
   {"input": "Organiser un voyage", "status": "planned"}
   ```

   À la pause d'approbation, reprends avec `{"approve": true}` ou
   `{"approve": false}`.

Le serveur Studio est **séparé** du backend Express : leurs threads et
checkpoints ne sont pas partagés.

## Voir les traces du backend existant

Pour observer les appels effectués depuis l'application actuelle, ajoute
`LANGSMITH_TRACING=true` au fichier `.env`, puis redémarre le backend avec
`npm run dev`. Suis la [configuration officielle des traces](https://docs.langchain.com/langsmith/trace-with-langchain)
pour sélectionner ton agent et son environnement LangSmith.

Attention : les entrées et sorties tracées sont envoyées à LangSmith.

Les étapes ci-dessus n'ont pas été testées avec ta clé LangSmith.
