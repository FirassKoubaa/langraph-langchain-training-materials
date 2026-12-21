import { ChatOpenAI } from "@langchain/openai";
import { loadEnv } from "./env";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatGroq } from "@langchain/groq";

// Identifie les fournisseurs pris en charge par le backend.
export type Provider = "openai" | "gemini" | "groq";

// Crée le modèle de chat selon PROVIDER, puis selon les clés API disponibles.
export function createChatModel(): { provider: Provider; model: any } {
  loadEnv();

  // PROVIDER force explicitement un fournisseur; sinon la première clé disponible est utilisée.
  const forced = (process.env.PROVIDER || "").toLowerCase();
  const hasOpenai = !!process.env.OPENAI_API_KEY;
  const hasGemini = !!process.env.GOOGLE_API_KEY;
  const hasGroq = !!process.env.GROQ_API_KEY;

  // Température nulle : les réponses sont aussi déterministes que possible.
  const base = { temperature: 0 as const };

  if (forced === "openai" || (!forced && hasOpenai)) {
    return {
      provider: "openai",
      model: new ChatOpenAI({
        ...base,
        model: "gpt-4o-mini",
      }),
    };
  }

  if (forced === "gemini" || (!forced && hasGemini)) {
    return {
      provider: "gemini",
      model: new ChatGoogleGenerativeAI({
        ...base,
        model: "gemini-2.0-flash-lite",
      }),
    };
  }

  if (forced === "groq" || (!forced && hasGroq)) {
    return {
      provider: "groq",
      model: new ChatGroq({
        ...base,
          model: "qwen/qwen3.8-27b",
      }),
    };
  }

  // Repli par défaut vers Groq si aucune clé ni PROVIDER valide n'a été configuré.
  return {
    provider: "groq",
    model: new ChatGroq({
      ...base,
      model: "qwen/qwen3.8-27b",
    }),
  };
}
