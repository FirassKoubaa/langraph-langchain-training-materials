import { createChatModel } from "./lc-model";
import { AskResult, AskResultSchema } from "./schema";

// Point d'entrée métier : transforme une question en réponse structurée.
export async function askStructured(query: string): Promise<AskResult> {
  const { model } = createChatModel();

  // Les instructions restent courtes afin de laisser suffisamment de place au schéma.

  // Instruction globale appliquée à toute la conversation avec le modèle.
  const system = "You are a concise assistant. Return only the requested JSON.";
  // Message utilisateur construit avec la question reçue depuis l'API HTTP.
  const user =
    `Summarize for a beginner:\n` +
    `"${query}"\n` +
    `Return fields: summary (short paragraph), confidence (0..1)`;

  // Adapte le modèle pour demander une sortie conforme au schéma Zod.
  const structured = model.withStructuredOutput(AskResultSchema);

  // Le tableau représente la conversation envoyée au modèle.
  const result = await structured.invoke([
    {
      role: "system",
      content: system,
    },
    {
      role: "user",
      content: user,
    },
  ]);

  return result;
}
