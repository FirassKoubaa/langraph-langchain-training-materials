import express from "express";
import cors from "cors";
import { loadEnv } from "./env";
import { askStructured } from "./ask-core";

// Charge les variables comme PORT et les clés API avant de démarrer les composants.
loadEnv();

// Instance Express qui accueille les routes HTTP du backend.
const app = express();

app.use(
  cors({
    origin: ["http://localhost:3000"],
    methods: ["POST", "GET", "OPTIONS", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: false,
  })
);

// Le middleware décode automatiquement le corps JSON des requêtes entrantes.
app.use(express.json());

// Route principale : reçoit une question et retourne le résultat structuré du modèle.
app.post("/ask", async (req, res) => {
  try {
    // Extrait la question du JSON et accepte aussi les champs envoyés avec un corps vide.
    const { query } = req.body ?? {};
    if (!query || !String(query).trim()) {
      return res.status(400).json({ error: "Field 'query' is required" });
    }

    // Journalise la demande puis délègue sa conversion structurée à la couche métier.
    console.log("Received query:", query);
    const out = await askStructured(query);
    console.log("Response:", out);

    return res.status(200).json(out);
  } catch (err: any) {
    // Les erreurs internes sont journalisées sans arrêter le serveur Express.
    console.error("Error:", err);
    return res.status(500).json({
      error: "Failed to answer",
      details: err.message,
    });
  }
});

const PORT = process.env.PORT;

app.listen(PORT, () => {
  console.log(`api is listening to port ${PORT}`);
});
