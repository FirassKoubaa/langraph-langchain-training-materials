// Route Express responsable de recevoir les questions envoyées par le frontend.
import { Router } from "express";
import { SearchInputSchema } from "../utils/schemas";
import { runSearch } from "../search_tool/8-searchChain";

// Router dédié aux endpoints de recherche.
export const searchRouter = Router();

// Endpoint POST /. Une requête valide possède notamment la propriété "q".
searchRouter.post("/", async (req, res) => {
  try {
    // Zod vérifie et normalise les données reçues avant leur utilisation.
    const input = SearchInputSchema.parse(req.body);

    // Lance la chaîne LCEL qui choisit le mode web ou direct.
    const result = await runSearch(input);

    // Retourne la réponse finale au format JSON avec le statut HTTP 200.
    res.status(200).json(result);
  } catch (e) {
    // Une requête invalide ou une erreur interne est renvoyée avec le statut 400.
    const errorMessage = (e as Error)?.message ?? "unknown error occured";
    res.status(400).json({ error: errorMessage });
  }
});
