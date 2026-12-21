import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { getChatModel } from "../shared/models";
import { SummarizeInputSchema, SummarizeOutputSchema } from "./schemas";

export async function summarize(text: string) {
  // step 1 : validate and parse the input text using the schema
  const { text: raw } = SummarizeInputSchema.parse({ text });

  // step 2 : clip the text to a maximum of 4000 characters to fit model input constraints
  const clipped = clip(raw, 4000);

  const model = getChatModel({ temperature: 0.2 });

  // step 3 : request the summary from the model with strict rules to avoid hallucinations
  const res = await model.invoke([
    // system message with strict guidelines for summarization
    new SystemMessage(
      [
        "You are a helpful assistant that writes short, accurate summaries.",
        "Guidelines:",
        "- Be factual and neutral, aviod marketing language.",
        "- 5-8 sentences; no lists unless absolutely necessary.",
        "- Do NOT invent sources; you only summarize the provided text.",
        "- Keep it readable for beginners",
      ].join("\n") // join the guidelines into a single string
    ),
    // human message with the content to be summarized
    new HumanMessage(
      [
        "Summarize the following content for a beginner friendly audience.",
        "Focus on key facts and remove fluff",
        "TEXT:",
        clipped,
      ].join("\n\n") // join the human message content into a single string with double newlines for readability
    ),
  ]);
  // Note : SystemMessage vs HumanMessage  
  // SystemMessage provides the model with instructions and guidelines, 
  // while HumanMessage contains the actual content to be summarized.

  // step 4 : normalize the model output to remove excessive whitespace and cap the length
  const rawModelOutput =
    typeof res.content === "string" ? res.content : String(res.content);

  // normalize the raw model output to remove excessive whitespace and cap the length
  const summary = normalizeSummary(rawModelOutput);

  // step 5 : return the normalized summary using the output schema
  return SummarizeOutputSchema.parse({ summary });
}

// clip ensures the string does not exceed the specified maximum length
function clip(s: string, max: number) {
  return s.length > max ? s.slice(0, max) : s;
}

// normalizeSummary cleans up the summary by removing excessive whitespace and capping its length
function normalizeSummary(s: string) {
  const t = s
    .replace(/\s+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return t.slice(0, 2500);
}
