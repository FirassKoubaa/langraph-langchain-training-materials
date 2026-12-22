// 6

// answer, sources
// final polish

import { RunnableLambda } from "@langchain/core/runnables";
import { candidate } from "./2-types";
import { SearchAnswerSchema } from "../utils/schemas";
import { getChatModel } from "../shared/models";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";

// LCEL extra step : final validation and polishing of the candidate answer
export const finalValidateAndPolish = RunnableLambda.from(
  async (candidate: candidate) => {
    const finalDraft = {
      answer: candidate.answer,
      sources: candidate.sources ?? [],
    };
    // On effectue une première validation du brouillon final avec le schéma de réponse attendu.
    const parsed1 = SearchAnswerSchema.safeParse(finalDraft);
    // Si la première validation réussit, on retourne directement les données validées.
    if (parsed1.success) return parsed1.data;

    // Si la première validation échoue, on tente une réparation en une seule étape via le modèle de chat (vérification supplémentaire).
    const repaired = await repairSearchAns(finalDraft);
    const parsed2 = SearchAnswerSchema.safeParse(repaired);
    // Si la deuxième validation réussit, on retourne les données validées.
    if (parsed2.success) return parsed2.data;
  }
);

// Fonction utilitaire pour réparer un objet JSON afin qu'il corresponde au schéma attendu.
async function repairSearchAns(
  obj: any
): Promise<{ answer: string; sources: string[] }> {
  const model = getChatModel({ temperature: 0.2 });

  const response = await model.invoke([
    // On demande au modèle de corriger l'objet JSON pour qu'il corresponde au schéma attendu.
    new SystemMessage(
      [
        "You fix json objects to match a given schema",
        "Respond only with valid json object",
        "Schema: {answer: string; sources: string[] (urls as strings) }",
      ].join("\n")
    ),
    // On fournit l'objet JSON à réparer au modèle.
    new HumanMessage(
      [
        "Make this exactly to the schema. Ensure sources is an array of URL strings",
        "Input JSON:",
        JSON.stringify(obj),
      ].join("\n\n")
    ),
  ]);

  // On extrait le texte de la réponse du modèle.
  const text =
    typeof response.content === "string"
      ? response.content
      : String(response.content);
  // On extrait le JSON de la réponse du modèle.
  const json = extractJson(text);

  // Si l'extraction du JSON échoue, on retourne un objet vide par défaut.
  return {
    answer: String(json?.answer ?? "").trim(),
    sources: Array.isArray(json?.sources) ? json?.sources?.map(String) : [],
  };
}

// Fonction utilitaire pour extraire un objet JSON d'une chaîne de caractères.
function extractJson(input: string) {
  const start = input.indexOf("{"); // On cherche le premier caractère '{' pour localiser le début du JSON.
  const end = input.indexOf("}"); // On cherche le premier caractère '}' pour localiser la fin du JSON.
  if (start === -1 || end === -1 || end <= start) return {}; // Si le JSON n'est pas correctement délimité, on retourne un objet vide.

  try {
    return JSON.parse(input.slice(start, end + 1)); // On tente de parser le JSON extrait.
  } catch {
    return {};
  }
}
