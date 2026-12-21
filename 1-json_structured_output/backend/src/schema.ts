import { z } from "zod";

// Schéma de sortie imposé au modèle : il garantit une réponse JSON avec les bons types.
export const AskResultSchema = z.object({
  // Résumé textuel, obligatoire et limité à 1000 caractères.
  summary: z.string().min(1).max(1000),
  // Niveau de confiance normalisé : 0 signifie très incertain, 1 très certain.
  confidence: z.number().min(0).max(1),
});

// Type TypeScript dérivé automatiquement du schéma Zod.
export type AskResult = z.infer<typeof AskResultSchema>;
