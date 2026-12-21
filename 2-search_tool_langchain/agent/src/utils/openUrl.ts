import { convert } from "html-to-text";
import { OpenUrlOutputSchema } from "./schemas";

// fetch each and every page
// the LLM itself can't browse the web
// our code -> act as a browser tool , decide exactly what content is safe and what we want the model
// to show

// we fetch the url , strip all the unnecessary infos, keep exact article like content that we need

export async function openUrl(url: string) {
  // step1 : validate and normalize the URL
  const normalized = validateUrl(url);

  // step 2 - fetch the page by ourself
  // LLM cant browse
  // generic node fetch
  // avoid instant 403 on strict websites

  // step 2a: make the request with proper headers to avoid 403
  const res = await fetch(normalized, {
    headers: {
      "User-Agent": "agent-core/1.0 (+course-demo)",
    },
  });

  // step 2b: check for HTTP errors before proceeding
  if (!res.ok) {
    const body = await safeText(res);
    throw new Error(`OpenURL failed ${res.status} - ${body.slice(0, 200)}`);
  }

  // step 3 : get content type and raw text of the response
  const contentType = res.headers.get("content-type") ?? "";
  const raw = await res.text();

  // step 4 html -> plain text : convert only if content type is HTML, otherwise keep raw text
  const text = contentType.includes("text/html")
    ? convert(raw, {
      // convert HTML to plain text
        wordwrap: false, // do not wrap words
        // skip unnecessary elements like nav, header, footer, script, and style
        selectors: [
          {
            selector: "nav",
            format: "skip",
          },
          {
            selector: "header",
            format: "skip",
          },
          {
            selector: "footer",
            format: "skip",
          },
          {
            selector: "script",
            format: "skip",
          },
          {
            selector: "style",
            format: "skip",
          },
        ],
      })
    : raw;

  // step 5 : collapse whitespace and cap the content length to 8000 characters
  const cleaned = collapseWhitespace(text); // collapse consecutive whitespace into a single space and trim
  const capped = cleaned.slice(0, 8000); // cap content length to 8000 characters

  // step 6 : return the cleaned and capped content along with the normalized URL
  return OpenUrlOutputSchema.parse({
    url: normalized,
    content: capped,
  });
}

// validateUrl ensures the URL is properly formatted and uses http/https protocol
function validateUrl(url: string) {
  try {
    const parsed = new URL(url);
    // https:
    if (!/^https?:$/.test(parsed.protocol)) {
      throw new Error("only http/https are supported");
    }

    return parsed.toString();
  } catch {
    throw new Error("Invalid Url");
  }
}

// safeText attempts to parse the response as JSON, falling back to a placeholder if it fails
async function safeText(res: Response) {
  try {
    return await res.json();
  } catch {
    return "<no body>";
  }
}

// collapseWhitespace replaces consecutive whitespace characters with a single space and trims the string
function collapseWhitespace(s: string) {
  return s.replace(/\s+/g, " ").trim();
}
