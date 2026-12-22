// 3
// Ce module décide si une question doit être résolue avec ou sans recherche web.
import { RunnableLambda } from "@langchain/core/runnables";
import { SearchInputSchema } from "../utils/schemas";

// Décide si une question doit être traitée via le web ou directement (via le LLM local, sans recherche externe).
export function routeStrategy(q: string): "web" | "direct" {
  // Normalise la question pour rendre les expressions régulières insensibles à la casse.
  const trimedQuery = q.toLowerCase().trim();

  // Une longue question nécessite souvent plusieurs informations ou sources.
  const isLongQuery = trimedQuery.length > 70;

  // Les années récentes peuvent indiquer une donnée susceptible d'avoir changé.
  const recentYearRegex = /\b20(2[4-9]|3[0-9])\b/.test(trimedQuery);

  // Si la question est longue ou concerne une année récente, il est probable qu'une recherche web soit nécessaire.
  // Ces motifs peuvent être adaptés selon le domaine : présentation, commerce, etc.
  const patterns: RegExp[] = [
    /\btop[-\s]*\d+\b/u, // ex: top 10, top-5
    /\bbest\b/u, // ex: best product, best movie
    /\brank(?:ing|ings)?\b/u, // ex: ranking, rankings
    /\bwhich\s+is\s+better\b/u, // ex: which is better
    /\b(?:vs\.?|versus)\b/u, // ex: A vs B, A versus B
    /\bcompare|comparison\b/u, // ex: compare A and B, comparison of products

    /\bprice|prices|pricing|cost|costs|cheapest|cheaper|affordable\b/u, // ex: price of product, cheapest option
    /\bunder\s*\d+(?:\s*[kK])?\b/u, // ex: under 100, under 5k
    /\p{Sc}\s*\d+/u, // ex: $100, €50

    /\blatest|today|now|current\b/u, // ex: latest news, current trends
    /\bnews|breaking|trending\b/u, // ex: breaking news, trending topics
    /\b(released?|launch|launched|announce|announced|update|updated)\b/u, // ex: released in 2024, updated version
    /\bchangelog|release\s*notes?\b/u, // ex: changelog, release notes

    /\bdeprecated|eol|end\s*of\s*life|sunset\b/u, // ex: deprecated feature, end of life
    /\broadmap\b/u, // ex: product roadmap

    /\bworks\s+with|compatible\s+with|support(?:ed)?\s+on\b/u, // ex: works with iOS, supported on Windows
    /\binstall(ation)?\b/u, // ex: installation guide, install software

    /\bnear\s+me|nearby\b/u, // ex: restaurants near me, nearby stores
  ];

  // Vérifie si la question correspond à l'un des motifs définis.
  const isQueryPresentInPatterns = patterns.some((pattern) =>
    pattern.test(trimedQuery)
  );

  // Si au moins un critère correspond, un accès aux sources externes est préférable.
  if (isLongQuery || recentYearRegex || isQueryPresentInPatterns) {
    return "web";
  } else {
    return "direct";
  }
}

// Note : LCEL means "LangChain expression langage" (LangChain expression language)
// Note : RunnableLambda is a utility to create a lambda function that can be executed with input validation and transformation.

// Fonction pure qui valide l'entrée, détermine le mode de routage et retourne { q, mode }.
export const searchInputTriggered = (input: { q: string }) => {
  const { q } = SearchInputSchema.parse(input);
  const mode = routeStrategy(q);
  return { q, mode };
};

// Étape LCEL : valide la question puis transforme { q } en { q, mode }.
// Crée une étape LCEL à partir de la fonction searchInputTriggered.
// Cette étape peut être utilisée dans un pipeline LCEL pour déterminer automatiquement si une recherche web est nécessaire.
// Le résultat de cette étape inclut le mode de routage, permettant au pipeline de décider s'il faut effectuer une recherche web ou non.
// Usage example:
// const result = await routerStep.run({ q: "latest iPhone price" });
// console.log(result); // { q: "latest iPhone price", mode: "web" }
// The mode can be either "web" or "direct" depending on the query content.
// The routerStep can be integrated into a larger LCEL pipeline to automate query handling based on the determined mode.
export const routerStep = RunnableLambda.from(searchInputTriggered);
