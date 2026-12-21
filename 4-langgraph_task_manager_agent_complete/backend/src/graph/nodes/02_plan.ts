import { ChatOpenAI } from "@langchain/openai";
import { ChatGroq } from "@langchain/groq";
import { z } from "zod";
import { env } from "../../utils/env";
import { State } from "../types";

const PlanSchema = z.object({
  steps: z
    .array(z.string().min(3, "Keep each step a short sentence"))
    .max(150, "Keep each step concise")
    .min(1)
    .max(10),
});

// infer here means we are deriving the TypeScript type from the Zod schema, 
// so Plan will have the same structure as defined in PlanSchema
// it s not used now, but could be useful for type checking later
// and wd can use it on the line number 72 to ensure type safety for plan.steps
// exactly like the following line where we access plan.steps

type Plan = z.infer<typeof PlanSchema>;

function makeModel() {
  // with OPENAPI
  // return new ChatOpenAI({
  //   apiKey: env.OPENAI_API_KEY,
  //   model: env.OPENAI_MODEL,
  //   temperature: 0.2,
  // });
  // with GROQ
  return new ChatGroq({
    apiKey: env.GROQ_API_KEY,
    model: env.GROQ_MODEL,
    temperature: 0.2,
  });
}

const SYSTEM = [
  "You are a helpful planner.",
  "Return only JSON that matches the schema.",
  "Keep steps concrete, actionable and beginner friendly",
].join("\n");

function userPrompt(input: string) {
  return [
    `User goal: "${input}"`,
    "Draft a small plan with 3-5 steps",
    "- Each step is a short sentence",
  ].join("\n");
}

function takeFirstN(arr: string[], n = 5): string[] {
  return Array.isArray(arr) ? arr.slice(0, Math.max(0, n)) : [];
}

export async function PlanNode(state: State): Promise<Partial<State>> {
  if (state.status === "cancelled") return {};

  const model = makeModel();

  const structured = model.withStructuredOutput(PlanSchema);

  const plan = await structured.invoke([
    {
      role: "system",
      content: SYSTEM,
    },

    {
      role: "human",
      content: userPrompt(state.input),
    },
  ]);

  const steps = takeFirstN(plan.steps, 5);

  return { steps, status: "planned" };
}
