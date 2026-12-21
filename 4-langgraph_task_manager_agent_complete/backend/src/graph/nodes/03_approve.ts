// role -> pause the graph to ask the user/human -> Approve these steps ?
// true, false
// write { approved } state

import { State } from "../types";

export async function approveNode(state: State,context: any): Promise<Partial<State>> {
  if (state.status === "cancelled") return {};

  // extract steps from the state for approval
  const steps = state.steps ?? [];

  // if there are no steps, we can auto-approve
  // no steps in this case means that the model didn't generate any actionable steps
  // so we can safely mark it as approved without user intervention
  // but concretly that can't happen if the planning node always generates at least one step

  if (steps.length === 0) {
    return {
      approved: true,
      message: "No steps to approve; procedding->",
    };
  }

  //https://docs.langchain.com/oss/javascript/langgraph/interrupts
  // interrupt is a  native langraph function got from the context passed by LangGraph, used to pause the workflow and request user approval

// per run helper passeed by langgraph in the node context
// interrupt({steps}) -> pauses
//  {threadID, steps} -> send back to UI
// post api call to approve endpoint
// backend -> resume -> new Command

  // call the interrupt function to pause the workflow and request user approval
  const interrupt = context?.interrupt as (payload: unknown) => Promise<unknown>;

  // request user approval via interrupt
  const decision = await interrupt({
    type: "approval_request",
    steps,
  });

  // decision will contain the user's response from the interrupt
  // it could be an object with an "approve" property or a simple boolean
  let approved: boolean;
  // check if the decision is an object with an "approve" property
  if (decision && typeof decision === "object" && "approve" in (decision as any)) {
    // extract the approval decision from the object and convert it to a boolean
    approved = !!(decision as any).approve;
  } else {
    // if the decision is not an object with an "approve" property, treat it as a boolean directly
    approved = !!decision;
  }

  // return the approval decision as part of the state
  return {
    approved,
  };
}
