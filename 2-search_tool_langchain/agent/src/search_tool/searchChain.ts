// 8

// Chaîne principale LCEL : elle orchestre les trois grandes étapes de la recherche.
import { RunnableBranch, RunnableSequence } from "@langchain/core/runnables";
import { webPath } from "./webPipeline";
import { directPath } from "./directPipeline";
import { routerStep } from "./routeStrategy";
import { finalValidateAndPolish } from "./finalValidate";
import { SearchInput } from "../utils/schemas";

// RunnableBranch sélectionne dynamiquement un chemin selon la propriété mode.
const branch = RunnableBranch.from<{ q: string; mode: "web" | "direct" }, any>([
  // Pour les questions nécessitant des informations actuelles, utilise la recherche web.
  [(input) => input.mode === "web", webPath],
  // Sinon, interroge directement le modèle sans parcourir Internet.
  directPath,
]);

// L'exécution est séquentielle :
// 1. routerStep ajoute le mode choisi à la requête.
// 2. branch exécute webPath ou directPath.
// 3. finalValidateAndPolish vérifie le format final de la réponse.
export const searchChain = RunnableSequence.from([
  routerStep,
  branch,
  finalValidateAndPolish,
]);

// Point d'entrée pratique utilisé par la route HTTP.
export async function runSearch(input: SearchInput) {
  return await searchChain.invoke(input);
}
