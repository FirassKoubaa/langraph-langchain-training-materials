// Charge les variables d'environnement depuis le fichier .env.
import "dotenv/config";
// Express crée le serveur HTTP et CORS autorise les requêtes depuis le frontend configuré.
import express from "express";
import cors from "cors";
import { searchRouter } from "./routes/search_lcel";

// Instance principale de l'application Express.
const app = express();

// Autorise uniquement l'origine définie dans ALLOWED_ORIGIN.
app.use(
  cors({
    origin: process.env.ALLOWED_ORIGIN,
  })
);

// Analyse les corps JSON envoyés avec les requêtes HTTP.
app.use(express.json());

// Toutes les routes commençant par /search sont traitées par searchRouter.
app.use("/search", searchRouter);

// Utilise PORT si il est défini, sinon démarre le serveur sur le port 5174.
const port = Number(process.env.PORT ?? 5174);
app.listen(port, () => {
  console.log(`server is now running on port ${port}`);
});
