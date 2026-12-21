// search the internet tool
// u give it a natural language query (the user's query)
// it calls tavily under the hood
// it returns a clean array of search hits -> WebSearchResultSchema

import { env } from "../shared/env";
import { WebSearchResultSchema, WebSearchResultsSchema } from "./schemas";

// effectue une recherche web en utilisant l'API Tavily et retourne les résultats normalisés
export async function webSearch(q: string) {
  const query = (q ?? "").trim(); // trim the query to remove leading/trailing whitespace
  if (!query) return []; // return an empty array if the query is empty

  return await searchTavilyUtil(query);
}

// effectue la recherche réelle en appelant l'API Tavily et normalise les résultats
async function searchTavilyUtil(query: string) {
  if (!env.TAVILY_API_KEY) {
    throw new Error("TAVILY_API_KEY is missing");
  }

  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",

      Authorization: `Bearer ${env.TAVILY_API_KEY}`,
    },
    body: JSON.stringify({
      query,
      search_depth: "basic",
      max_results: 5,
      include_answer: false,
      include_images: false,
    }),
  });

  // check if the response is successful before parsing the body
  if (!response.ok) { // if the response is not successful, handle the error
    // production lesson

    const text = await safeText(response);
    throw new Error(`Tavily error, ${response.status}- ${text}`);
  }
  // if response is successful, proceed to parse the body
  // parse and normalize the search results using the defined schema
  const data = await response.json();
  const results = Array.isArray(data?.results) ? data.results : [];

  // limit the number of results to 5 and normalize each result using the WebSearchResultSchema
  
  const normalized = results.slice(0, 5).map((r: any) =>
    WebSearchResultSchema.parse({
      title: String(r?.title ?? "").trim() || "Untitled",
      url: String(r?.url ?? "").trim(),
      snippet: String(r?.content ?? "")
        .trim()
        .slice(0, 220),
    })
  );

  return WebSearchResultsSchema.parse(normalized);
}

// safely extracts text from a Response object, returning "<no body>" if parsing fails
async function safeText(res: Response) {
  try {
    return await res.json();
  } catch {
    return "<no body>";
  }
}
