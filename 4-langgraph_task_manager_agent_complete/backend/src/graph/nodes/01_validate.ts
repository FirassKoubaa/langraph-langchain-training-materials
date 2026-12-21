// first node after START node
// user input is correct

import type { State } from "../types";

// It validates the user input for the task manager agent.
// It ensures that the input is not empty and trims any leading or trailing whitespace.
// It also enforces a maximum length for the input, truncating it if necessary.
// If the input is invalid, it returns a cancelled status with an appropriate message.
// If the input is valid, it returns the sanitized input for further processing.
export async function ValidateNode(state: State): Promise<Partial<State>> {
  const raw = state.input ?? "";
  const trimInput = raw.trim();

  // upu may add more validations here, like checking for forbidden words or patterns
  // lot of extra checks

  if (trimInput.length === 0) {
    return {
      status: "cancelled",
      message: "Input is empty. Please provide a proper task to start",
    };
  }

  const MAX = 300;
  const safeInput =
    trimInput.length > MAX ? trimInput.slice(0, MAX) + "..." : trimInput;

  return {
    input: safeInput,
  };
}
