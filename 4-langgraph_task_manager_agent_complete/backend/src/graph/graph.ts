// define and compile the langgraph workflow
// startAgentRun
// resumeAgentRun

import {Annotation,Command,END,MemorySaver,START,StateGraph} from "@langchain/langgraph";
import { ValidateNode } from "./nodes/01_validate";
import { PlanNode } from "./nodes/02_plan";
import { approveNode } from "./nodes/03_approve";
import { executeNode } from "./nodes/04_execute";
import { finalizeNode } from "./nodes/05_finalize";
import { makeInitialState, State } from "./types";

// define the state annotations for the workflow
// Each field in the state is annotated with its type for LangGraph to understand and validate.
// This helps ensure that the workflow operates on a well-defined state structure.
// The annotations define the expected type for each field in the state.
// This is used by the StateGraph to enforce type safety and guide the workflow execution.
// The StateAnn object will be used to create the StateGraph and validate the state at each step.
// It serves as the blueprint for the workflow's state structure.
// It defines the types for each field in the state, which LangGraph uses to validate and manage the workflow execution.

const StateAnn = Annotation.Root({
  input: Annotation<string>,
  steps: Annotation<string[] | undefined>,
  approved: Annotation<boolean | undefined>,
  results: Annotation<Array<{ step: string; note: string }> | undefined>,
  status: Annotation<"planned" | "done" | "cancelled" | undefined>,
  message: Annotation<string | undefined>,
});

// linear path
// start -> validate -> plan -> approve -> execute  -> finalize -> end

// create the state graph builder with the defined state annotations
// this is likely the main entry point for defining the workflow's state transitions and nodes.
// it looks like a linear workflow where each node represents a step in the process.
// but it s not completely linear due to the conditional edge after the approve node.
const builder = new StateGraph(StateAnn)
  .addNode("validate", ValidateNode)
  .addNode("plan", PlanNode)
  .addNode("approve", approveNode)
  .addNode("execute", executeNode)
  .addNode("finalize", finalizeNode);

  // define the edges between the nodes to represent the workflow transitions
  // these edges determine the order in which the nodes are executed in the workflow
  // the START and END constants represent the entry and exit points of the workflow
  // the workflow will start at the "validate" node and proceed according to the defined edges and conditions.
builder.addEdge(START, "validate");
builder.addEdge("validate", "plan");
builder.addEdge("plan", "approve");

// conditional ->
  // the conditional edge after the "approve" node determines whether the workflow proceeds to "execute" or directly to "finalize" based on the approval status.
  // if approved, the workflow will continue to the "execute" node
  // if not approved, it will skip "execute" and go directly to "finalize"
builder.addConditionalEdges("approve", (s: typeof StateAnn.State) => {
  return s.approved ? "execute" : "finalize";
});

builder.addEdge("execute", "finalize");
builder.addEdge("finalize", END);

// create a memory saver to keep track of the workflow's state across invocations
// create a memory saver instance
// create a memory saver instance to persist the workflow state across different invocations
const checkPointer = new MemorySaver();
// compile the graph with the memory saver as the checkpointer
const graph = builder.compile({
  checkpointer: checkPointer,
});

// helper function to create a unique thread ID for each agent run
// this function generates a unique identifier for each agent run thread, ensuring that concurrent runs do not interfere with each other.
function createThreadId() {
  return `t_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

// function to start a new agent run with the given input
// it returns either an interrupt object with the thread ID and steps if the workflow is paused
// or the final state if the workflow completes without interruption
export async function startAgentRun(input: string): Promise<{ interrupt: { threadId: string; steps: string[] } } | { final: State }> {
  // create a new thread ID for this agent run
  const threadId = createThreadId();
  // configure the thread ID for this agent run
  const config = { configurable: { thread_id: threadId } };
  // invoke the graph with the initial state and the configured thread ID
  const result: any = await graph.invoke(makeInitialState(input), config);
  // check if the result indicates an interrupt (workflow paused)
  // if the result contains an interrupt, it means the workflow has been paused and requires user intervention
  // extract the first interrupt object from the result if it exists
  // if there is no interrupt, the workflow has completed successfully
  // if there is an interrupt, return it with the thread ID and steps
  if (result && result.__interrupt__) {
    const first = Array.isArray(result.__interrupt__)
      ? result.__interrupt__[0] // take the first interrupt if it's an array
      : result.__interrupt__; // take the interrupt object if it's not an array
      // extract the steps from the interrupt object
    const steps = (first?.value?.steps as string[]) ?? [];
    return {
      interrupt: {
        threadId,
        steps,
      },
    };
  }
  // if there was no interrupt, return the final state of the workflow
  return {
    final: result as State,
  };
}

// function to resume an agent run that was previously interrupted
// it takes the thread ID and an approval flag to continue the workflow
// returns the final state after resuming the workflow
export async function resumeAgentRun(args: {threadId: string;approve: boolean;}): Promise<State> {
  // extract the thread ID and approval flag from the arguments
  const { threadId, approve } = args;
  // configure the thread ID for resuming the agent run
  const config = { configurable: { thread_id: threadId } };
  // invoke the graph with the resume command and the configured thread ID
  // create a new Command object to resume the workflow with the approval flag
  // invoke the graph with the resume command and the configured thread ID
  const finalState = (await graph.invoke(
    new Command({ resume: { approve } }),
    config
  )) as State;

  // check if the final state indicates an interrupt (optional, depending on your workflow)
  // if needed, you can handle interrupts here by checking if finalState has an __interrupt__ property
  // if there is an interrupt, you may want to handle it similarly to the initial agent run
  // return the final state of the workflow after handling any interrupts
  return finalState;
}
