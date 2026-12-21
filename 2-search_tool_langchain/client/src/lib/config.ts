// URL de base de l'API backend (ex. http://localhost:5174).
// NEXT_PUBLIC_* est le préfixe obligatoire pour exposer une variable
// d'environnement au code exécuté dans le navigateur.
// Le "!" indique à TypeScript qu'on garantit sa présence (.env).
export const API_URL = process.env.NEXT_PUBLIC_API_URL!;
