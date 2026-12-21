import { State } from "../types";

// Finalize node for the task manager agent
// It determines the final status and message based on the approval and execution results.
// It uses the approval flag and the execution results to decide whether the task was completed or cancelled.
// It returns the final status, message, and the steps and results for record-keeping.
// It ensures that the final state accurately reflects the outcome of the task, whether it was executed, cancelled, or completed without execution.
// It acts as the final checkpoint in the task manager agent's workflow, consolidating the outcomes of previous nodes.

  
export async function finalizeNode(state: State): Promise<Partial<State>> {
  const approved = state.approved ?? false;
  const results = state.results ?? [];
  const steps = state.steps ?? [];
  const currentStatus = state.status;

  // Determine the final status based on the current status and approval flag.
  let status: State["status"];

  // If the current status is "cancelled" or the task is not approved, mark it as cancelled.
  if (currentStatus === "cancelled" || approved === false) {
    status = "cancelled";
  } else {
    status = "done";
  }

  // Determine the final message based on the status and the presence of steps and results.
  // If the status is cancelled, provide a message indicating cancellation.
  // If the status is done, provide a message based on the execution results and steps.
  // Compose the final message based on the status and the presence of steps and results.
  // The message should reflect whether the task was cancelled, completed with results, or completed without execution notes.
  
  let message: string;
  if (status === "cancelled") {
    message =
      state.message ??
      (steps.length
        ? "User rejected the plan. Nothing executed"
        : "Cancelled before starting");
  } else {
    message =
      state.message ??
      (results.length
        ? `Completed ${results.length} steps`
        : steps.length
        ? "Plan is approved. No execution notes were generated"
        : "Finished");
  }

  // Return the final state including the status, message, steps, and results.
  return {
    status,
    message,
    steps,
    results,
  };
}
