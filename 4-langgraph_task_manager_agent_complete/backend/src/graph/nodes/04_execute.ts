import { ChatOpenAI } from "@langchain/openai";
import { z } from "zod";
import { env } from "../../utils/env";
import { State } from "../types";
import { ChatGroq } from "@langchain/groq";

// Node to execute approved steps and generate notes for each step from the task manager agent
// It expects the state to have an "approved" flag and a list of steps.
// It will generate notes for each step and return them along with the execution status.
const NotesSchema = z.object({
  notes: z.array(z.string().min(1).max(500)).min(1).max(20),
});

// infer here the TypeScript type for the notes structure from the Zod schema
type Notes = z.infer<typeof NotesSchema>;

function makeModel() {
  // return new ChatOpenAI({
  //   apiKey: env.OPENAI_API_KEY,
  //   model: env.OPENAI_MODEL,
  //   temperature: 0.2,
  // });
  return new ChatGroq({
    apiKey: env.GROQ_API_KEY,
    model: env.GROQ_MODEL,
    temperature: 0.2,
  });
}

function createHumanPromptContent(steps: string[]) {
  const list = JSON.stringify(steps, null, 0);

  return [
    "You are a concise assistant.",
    'Given a list of steps, return a JSON object {"notes" : string[]}',
    "Rules:",
    "notes.length must be equals as steps.length",
    "Each note <=300 characters",
    "Plain text, no markdown",
    "",
    `Steps = ${list}`,
  ].join("\n");
}

// Execute node for the task manager agent
// It checks if the steps are approved, generates notes for each step using the model, and returns the results along with the execution status.
export async function executeNode(state: State): Promise<Partial<State>> {
  // If the steps are not approved, do nothing and return an empty object.
  // but that doesn't mean the node failed; it simply didn't execute any steps.
  // and concretly that s can t happen cas the LLM will always receive the steps only if approved.
  // Therefore, this node only executes when steps are approved and present.
  if (!state.approved) return {};

  // Extract the steps from the state, defaulting to an empty array if not present.
  const steps = state.steps ?? [];
  if (steps.length === 0) return {};

  const model = makeModel();
  const structured = model.withStructuredOutput(NotesSchema);

  const out: Notes = await structured.invoke([
    {
      role: "system",
      content: "Return only valid JSON matching the schema",
    },
    {
      role: "human",
      content: createHumanPromptContent(steps),
    },
  ]);

  // Map the generated notes to the corresponding steps, ensuring the count matches the shorter of the two arrays.
  // Determine the number of steps to process based on the shorter of the steps and notes arrays.
  const count = Math.min(steps.length, out.notes.length);
  // Create an array of results, pairing each step with its corresponding note.
  const results = Array.from({ length: count }, (_, i) => ({
    step: steps[i],
    note: out.notes[i],
  }));

  // Return the results along with the execution status and a message indicating how many steps were executed.
  return {
    results,
    status: "done",
    message: `Executed ${results.length} step(s)`,
  };
}
