// 4

// top 10 engineering collges in India 2025 ?

// search the web ->
// visit every result page ->
// summarize
// return the candidate, answer, sources, mode

// types in ui -> search the web -> visit every result page -> summarize

import { RunnableLambda, RunnableSequence } from "@langchain/core/runnables";
import { webSearch } from "../utils/webSearch";
import { openUrl } from "../utils/openUrl";
import { summarize } from "../utils/summarize";
import { candidate } from "./2-types";
import { getChatModel } from "../shared/models";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";

const setTopResults = 5;

// dans la sequence des chain c'est la STEP 1 : webSearchStep
// Étape LCEL pour effectuer une recherche web et retourner les résultats.
export const webSearchStep = RunnableLambda.from(
  async (input: { q: string; mode: "web" | "direct" }) => {
    const results = await webSearch(input.q); // tavily

    return {
      ...input,
      results,
    };
  }
);

// dans la sequence des chain c'est la STEP 2 : openAndSummarizeStep
// Étape LCEL pour ouvrir les pages des résultats de recherche et en résumer le contenu.
export const openAndSummarizeStep = RunnableLambda.from(
  async (input: { q: string; mode: "web" | "direct"; results: any[] }) => {
    // Si aucun résultat n'est disponible, retourne immédiatement avec un fallback "no-results".
    if (!Array.isArray(input.results) || input.results.length === 0) {
      return {
        ...input,
        pageSummaries: [],
        fallback: "no-results" as const,
      };
    }

    // Extrait les 5 premiers résultats à traiter.
    const extractTopResults = input.results.slice(0, setTopResults);

    // Ouvre chaque page et résume son contenu. Les résultats sont traités de manière asynchrone et regroupés.
        // Promise.allSettled() attend TOUTES les promesses (même celles qui échouent) et retourne un tableau
        // d'objets PromiseSettledResult avec TOUJOURS cette structure :
        //   - { status: "fulfilled", value: T }     → succès : value contient { url, summary }
        //   - { status: "rejected", reason: Error } → échec  : reason contient l'erreur
        // Cela évite qu'un seul échec fasse planter tout le traitement (contrairement à Promise.all).
    const settledResults = await Promise.allSettled(
      extractTopResults.map(async (result: any) => {
        const opened = await openUrl(result.url);
        const summarizeContent = await summarize(opened.content);

        return {
          url: opened.url,
          summary: summarizeContent.summary,
        };
      })
    );

        // Filtre les résultats réussis (status === "fulfilled") et extrait leur valeur (.value)
        // qui contient l'objet { url, summary } retourné par la map ci-dessus.
    const settledResultsPageSummaries = settledResults
      .filter((settledResult) => settledResult.status === "fulfilled")
      .map((s) => s.value);

    //edge case: allsetted every case fails
    if (settledResultsPageSummaries.length === 0) {
      const fallbackSnippetSummaries = extractTopResults
        .map((result: any) => ({
          url: result.url,
          summary: String(result.snippet || result.title || "").trim(),
        }))
        .filter((x: any) => x.summary.length > 0);
      // Si aucun résumé de page n'est disponible, on utilise les snippets comme fallback.
      // snippets ca veu dire les extraits de texte disponibles dans les résultats de recherche, utilisés comme fallback si aucun résumé de page n'est disponible.
      return {
        ...input,
        pageSummaries: fallbackSnippetSummaries,
        fallback: "snippets" as const,
      };
    }
    // Retourne les résumés de page réussis avec un fallback "none".
    return {
      ...input,
      pageSummaries: settledResultsPageSummaries,
      fallback: "none" as const,
    };
  }
);

// dans la sequence des chain c'est la STEP 3 : ComposeStep
//  {q,pageSummaries : [{url, summary}], mode, fallback }

// candidate -> answer, sources, mode

// ComposeStep prend en entrée { q, pageSummaries, mode, fallback } et retourne { answer, sources, mode }.
// Il utilise le modèle de chat pour générer une réponse concise basée sur les résumés de page fournis.
// Si aucun résumé de page n'est disponible, il génère une réponse directe en utilisant uniquement la question.
export const ComposeStep = RunnableLambda.from(
  async (input: {
    q: string;
    pageSummaries: Array<{ url: string; summary: string }>;
    mode: "web" | "direct";
    fallback: "no-results" | "snippets" | "none";
  }): Promise<candidate> => {
    const model = getChatModel({ temperature: 0.2 });

    // Si aucun résumé de page n'est disponible, on génère une réponse directe depuis le LLM en utilisant uniquement la question.
    if (!input.pageSummaries || input.pageSummaries.length === 0) {
      const directResponseFromModel = await model.invoke([
        new SystemMessage(
          [
            "You answer briefly and clearly for beginners",
            "If unsure, say so",
          ].join("\n")
        ),
        new HumanMessage(input.q),
      ]);

      const directAns = (
        typeof directResponseFromModel.content === "string"
          ? directResponseFromModel.content
          : String(directResponseFromModel.content)
      ).trim();

      return {
        answer: directAns,
        sources: [],
        mode: "direct",
      };
    }

    // Sinon, on utilise les résumés de page pour générer une réponse concise via le modèle de chat.
    const res = await model.invoke([
      new SystemMessage(
        [
          "You concisely answer questions using provided page summaries",
          "Rules:",
          "- Be accurate and netral",
          "- 5-8 sentences max",
          "- Use only the provided summaries; do not invent new facts",
        ].join("\n")
      ),
      new HumanMessage(
        [
          `Question: ${input.q}`,
          "Summaries:",
          JSON.stringify(input.pageSummaries, null, 2),
        ].join("\n")
      ),
    ]);
    // On extrait la réponse finale du modèle de chat.
    const finalAns =
      typeof res.content === "string" ? res.content : String(res.content);

    // On extrait les sources des résumés de page utilisés.
    const extractSources = input.pageSummaries.map((x) => x.url);

    return {
      answer: finalAns,
      sources: extractSources,
      mode: "web",
    };
  }
);

// dans la sequence des chain c'est la STEP globale : webPath 
// LCEL
//webSearchStep
//openAndSummarizeStep
//stepCompose

export const webPath = RunnableSequence.from([
  webSearchStep,
  openAndSummarizeStep,
  ComposeStep,
]);
