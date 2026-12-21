// define the state that flows through the LangGraph
// GRAPH = STATE + NODES + EDGES
// STATE is a bag of fields that every node can read/update

import { z } from "zod";

// planned -> plan is ready but noy yet approved
// done -> task is already executed and final result prepared
// cancelled -> in this case user rejected the flow , we stop gracefully

// ExecutionStatus represents the current state of a task in the workflow
export const ExecutionStatus = z.enum(["planned", "done", "cancelled"]);
// the type representing the execution status of a task in the workflow
// infer means extracting the TypeScript type from the Zod schema
export type ExecutionStatus = z.infer<typeof ExecutionStatus>;

// step result
// each executed step can produce a short and human readable outcome
export const StepResult = z.object({
  step: z.string(),
  note: z.string(),
});

// state -> zod schema

export const StateSchema = z.object({
  input: z.string().min(5, "input is required"),
  steps: z.array(z.string()).optional(),
  approved: z.boolean().optional(),
  results: z.array(StepResult).optional(),
  status: ExecutionStatus.optional(),
  message: z.string().optional(),
});

// State represents the overall state of the workflow, including input, steps, approval status, results, and execution status
// infer here means extracting the TypeScript type from the Zod schema
// why we are using zod and typescript together:
// Zod provides runtime validation and parsing of data, ensuring that the state conforms to the expected schema.
// TypeScript provides static type checking at compile time, improving developer experience and catching errors early.
export type State = z.infer<typeof StateSchema>;

// initial state helper
export function makeInitialState(input: string): State {
  return {
    input,
    status: "planned",
  };
}
