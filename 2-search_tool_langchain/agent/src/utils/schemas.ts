import { z } from "zod";

// Ces schémas Zod définissent les contrats de données échangés entre le backend,
// les outils web et les modèles d'IA. Ils permettent de rejeter une donnée invalide.

// définit la structure d'un résultat de recherche web individuel
export const WebSearchResultSchema = z.object({
  title: z.string().min(1),
  url: z.url(),
  snippet: z.string().optional().default(""),
});

// définit la structure d'une liste de résultats de recherche web
export const WebSearchResultsSchema = z.array(WebSearchResultSchema).max(10);

// définit le type TypeScript correspondant à une liste de résultats de recherche web
export type WebSearchResult = z.infer<typeof WebSearchResultsSchema>;

// définit la structure d'une entrée pour l'ouverture d'une URL
export const OpenUrlInputSchema = z.object({
  url: z.url(),
});

// définit la structure de la sortie après l'ouverture d'une URL
export const OpenUrlOutputSchema = z.object({
  url: z.url(),
  content: z.string().min(1),
});

// définit la structure d'une entrée pour la synthèse d'un texte
export const SummarizeInputSchema = z.object({
  text: z.string().min(50, "Need a bit more text to summarize"),
});

// définit la structure de la sortie après la synthèse d'un texte
export const SummarizeOutputSchema = z.object({
  summary: z.string().min(1),
});

// définit la structure d'une entrée pour une recherche
export const SearchInputSchema = z.object({
  q: z.string().min(5, "Please ask a specific query"),
});

// définit le type TypeScript correspondant à une entrée pour une recherche
export type SearchInput = z.infer<typeof SearchInputSchema>;

// définit la structure de la réponse à une recherche
export const SearchAnswerSchema = z.object({
  answer: z.string().min(1),
  sources: z.array(z.url()).default([]),
});

// définit le type TypeScript correspondant à la réponse à une recherche
export type SearchAnswer = z.infer<typeof SearchAnswerSchema>;
