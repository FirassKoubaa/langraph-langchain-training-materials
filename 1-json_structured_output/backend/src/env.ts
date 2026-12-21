import dotenv from "dotenv";

// Permet d'éviter de charger plusieurs fois le fichier .env lors des appels successifs.
let loaded = false;

// Charge les variables d'environnement depuis .env une seule fois par processus.
export function loadEnv(): void {
  if (loaded) return;
  dotenv.config();
  loaded = true;
}
