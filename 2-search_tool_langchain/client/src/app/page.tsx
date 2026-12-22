"use client";

// ============================================================================
// Page principale du chat (Next.js App Router).
// "use client" indique que ce composant s'exécute côté navigateur :
// on y utilise des hooks React (useState, useEffect, useRef) et fetch.
// ============================================================================

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { API_URL } from "@/lib/config";
import Link from "next/link";
import { FormEvent, useEffect, useRef, useState } from "react";

// Format de la réponse renvoyée par le backend (POST /search).
// "answer" = texte généré par l'agent, "sources" = URLs utilisées.
type SearchResponse = {
  answer: string;
  sources: string[];
};

// Un "tour" de conversation.
// - rôle "user" : simple message texte.
// - rôle "assistant" : réponse + sources + temps de réponse + erreur éventuelle.
// L'union discriminée sur "role" permet à TypeScript de savoir
// quels champs existent dans chaque cas.
type CurrentChatTurn =
  | {
      role: "user";
      content: string;
    }
  | {
      role: "assistant";
      content: string;
      sources: string[];
      time: number;
      error?: string;
    };

export default function Home() {
  // Texte saisi dans le champ de recherche.
  const [query, setQuery] = useState("");
  // Vrai pendant qu'une requête est en cours (bloque l'envoi, affiche "Thinking").
  const [loading, setLoading] = useState(false);
  // Historique des messages affichés dans le chat.
  const [chat, setChat] = useState<CurrentChatTurn[]>([]);

  // Référence vers la zone scrollable pour pouvoir scroller en bas.
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // À chaque nouveau message, on descend automatiquement vers le bas
  // pour garder le dernier message visible.
  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [chat]);

  // Envoie la question au backend et ajoute la réponse au chat.
  async function runSearch(prompt: string) {
    setLoading(true);
    // On ajoute immédiatement le message utilisateur (optimistic UI).
    setChat((old) => [...old, { role: "user", content: prompt }]);
    // On mesure le temps de réponse avec performance.now() (en ms).
    const oldTime = performance.now();

    try {
      // Appel HTTP vers l'API FastAPI/LangChain : POST {API_URL}/search
      // avec le corps JSON { q: prompt }.
      const res = await fetch(`${API_URL}/search`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ q: prompt }),
      });
      const json = await res.json();
      const timeDiff = Math.round(performance.now() - oldTime);
      // error handling : si le statut HTTP n'est pas 2xx...

      if (!res.ok) {
        const errorMsg = "Request failed";
        // ...on ajoute un message d'erreur de l'assistant au chat.
        setChat((old) => [
          ...old,
          {
            role: "assistant",
            content:
              "I tried to ans, but something went wrong. Please try again",
            sources: [],
            time: timeDiff,
            error: errorMsg,
          },
        ]);
        //success : réponse valide, on l'ajoute au chat avec ses sources.
      } else {
        const data = json as SearchResponse;
        setChat((old) => [
          ...old,
          {
            role: "assistant",
            content: data.answer,
            sources: data.sources,
            time: timeDiff,
          },
        ]);
      }
      // Erreur réseau / JSON invalide / backend inaccessible : même traitement.
    } catch (e) {
      const timeDiff = Math.round(performance.now() - oldTime);
      const errorMsg = "Request failed";
      setChat((old) => [
        ...old,
        {
          role: "assistant",
          content: "I tried to ans, but something went wrong. Please try again",
          sources: [],
          time: timeDiff,
          error: errorMsg,
        },
      ]);
    } finally {
      // Dans tous les cas, on arrête l'état de chargement.
      setLoading(false);
    }
  }

  // Soumission du formulaire (clic "Send" ou touche Entrée).
  async function handleChatSubmit(e: FormEvent) {
    e.preventDefault(); // empêche le rechargement de la page
    const prompt = query.trim();
    // On ignore les envois vides ou pendant un chargement.
    if (!prompt || loading) return;
    setQuery(""); // vide le champ immédiatement
    await runSearch(prompt);
  }

  return (
    // Conteneur pleine hauteur (h-dvh) en colonne : header, zone de chat, footer.
    <div className="flex h-dvh flex-col bg-[#f9fafb] text-gray-900">
      {/* En-tête : titre et description de l'application. */}
      <header className="border-b bg-white px-4 py-3 text-sm flex items-center justify-between">
        <div className="flex flex-col">
          <span className="font-medium text-gray-800">
            Search V1 (LCEL Web Agent)
          </span>
          <span className="text-[12px] text-gray-500">
            Answer with sources. Some queries will browse the web and some
            don't.
          </span>
        </div>
      </header>
      {/* Zone principale scrollable qui contient les messages et le formulaire. */}
      <main className="flex-1 overflow-y-auto px-4 py-6 space-y-6">
        {/* Écran d'accueil affiché uniquement quand le chat est vide. */}
        {chat.length === 0 && (
          <div className="mx-auto max-2-2xl text-center text-sm text-gray-500">
            <div className="text-base font-semibold text-gray-800 mb-1">
              Ask anything
            </div>
            <div className="text-[14px] leading-relaxed">
              Examples:
              <br />
              <code className="rounded bg-gray-100 px-1 py-2 text-[12px]">
                Something recent (needs to be loaded from web)  : Top 10 engineering colleges in France 2026
              </code>
              <br />
              <code className="rounded bg-gray-100 px-1 py-2 text-[12px]">
                Something known (doesn't need web)  : Explain what docker is for beginners
              </code>
            </div>
          </div>
        )}
        {/* On parcourt l'historique et on rend chaque message selon son rôle. */}
        {chat.map((turn, idx) => {
          // user role : bulle sombre alignée à droite.
          if (turn.role === "user") {
            return (
              <div
                key={idx}
                className="mx-auto max-w-2xl flex justify-end text-right"
              >
                <div className="inline-block rounded-2xl bg-gray-900 px-4 py-3 text-sm text-white shadow-md max-w-full">
                  <div className="whitespace-pre-wrap wrap-break-word">
                    {turn.content}
                  </div>
                </div>
              </div>
            );
          }

          //assitant : avatar "AI", bulle blanche, temps de réponse,
          // message d'erreur éventuel et liste des sources cliquables.
          return (
            <div
              key={idx}
              className="mx-auto max-w-2xl flex items-start gap-3 text-left"
            >
              <div className="flex h-8 w-8 flex-none items-center justify-center rounded-md bg-gray-800 text-[11px] text-white font-semibold">
                AI
              </div>
              <div className="flex-1 space-y-3">
                <div className="inline-block rounded-2xl bg-white px-4 py-3 text-sm text-gray-900 shadow-sm ring-1 ring-gray-200 whitespace-pre-wrap wrap-break-word">
                  {turn.content}
                </div>
                <div className="text-[11px] text-gray-500 flex flex-wrap items-center gap-x-2">
                  {/* Temps de réponse affiché en millisecondes. */}
                  {typeof turn.time === "number" && (
                    <span>answered in {turn.time} time</span>
                  )}
                  {/* Message d'erreur si la requête a échoué. */}
                  {turn?.error && <span>{turn.error}</span>}
                </div>
                {/* Bloc "Sources" rendu uniquement si l'assistant a renvoyé des URLs. */}
                {turn.sources && turn.sources.length > 0 && (
                  <div className="rounded-lg  bg-white px-3 py-2 text-[12px] shadow-sm ring-1 ring-gray-200">
                    <div className="text-[11px] font-medium text-gray-600 mb-1">
                      Sources
                    </div>
                    <ul className="space-y-1">
                      {turn.sources.map((source, idx) => (
                        <li key={idx} className="truncate">
                          {/* Lien externe : nouvel onglet + rel="noreferrer" pour la sécurité. */}
                          <Link
                            href={source}
                            target="_blank"
                            rel="noreferrer"
                            className="text-blue-500 underline underline-offset-4 break-all"
                          >
                            {source}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* Indicateur de chargement affiché pendant la requête. */}
        {loading && (
          <div className="mx-auto max-w-2xl flex items-start gap-3 text-left">
            <div className="flex h-8 w-8 flex-none items-center justify-center rounded-md bg-gray-700 text-[11px] font-semibold text-white">
              ...
            </div>
            <p className="inline-block rounded-2xl bg-white px-4 py-3 text-sm text-gray-900 shadow-sm ring-1 ring-gray-200">
              Thinking
            </p>
          </div>
        )}
        {/* Formulaire de saisie fixé en bas de la zone principale. */}
        <footer className="border-t bg-white px-4 py-4">
          <form
            onSubmit={handleChatSubmit}
            className="mx-auto flex w-full max-w-2xl items-center gap-2"
          >
            <div>
              {/* Champ contrôlé : sa valeur vient de l'état "query". */}
              <Input
                className="w-full resize-none"
                placeholder="Ask your query..."
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                disabled={loading}
              />
            </div>
            {/* Bouton désactivé pendant le chargement ou si la question
                fait moins de 5 caractères. */}
            <Button
              className="shrink-0"
              disabled={loading || query.trim().length < 5}
              type="submit"
            >
              {loading ? "..." : "Send"}
            </Button>
          </form>
        </footer>
      </main>
    </div>
  );
}
