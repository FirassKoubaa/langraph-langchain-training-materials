import { Router } from "express";
import { z } from "zod";
import { resumeAgentRun, startAgentRun } from "../graph/graph";

const router = Router();

// Route for starting an agent run
// Expects a JSON body with an "input" field containing the input for the agent run
// Returns a JSON response indicating the status of the agent run
// The response can indicate either a final result or a need for approval of an interrupt.
// The "approve" route expects a JSON body with "threadId" and "approve" fields and returns the final result after resuming the agent run.
// The "approve" route is used to approve or reject an interrupt generated during an agent run.
// Both routes return JSON responses with a "status" field indicating success or error.
// The "start" route is used to initiate an agent run.
const StartSchema = z.object({
  input: z.string().min(1, "Input is needed"),
});

// The "approve" route is used to approve or reject an interrupt during an agent run.
const ApproveSchema = z.object({
  threadId: z.string().min(1, "threadId is required"),
  approve: z.boolean(),
});

// Route for starting an agent run
router.post("/", async (req, res) => {
  // Parse and validate the request body against the StartSchema
  const parsed = StartSchema.safeParse(req.body);
  // If parsing fails, return a 400 error with a descriptive message
  if (!parsed.success) {
    return res.status(400).json({
      status: "error",
      error: "Error while parsing input",
    });
  }
  // If parsing succeeds, attempt to start the agent run
  try {
    const result = await startAgentRun(parsed.data.input);
    // Check if the result contains a final outcome or an interrupt requiring approval
    // If the result contains a final outcome, return it immediately
    if ("final" in result) {
      return res.json({
        status: "ok",
        data: {
          kind: "final",
          final: result.final,
        },
      });
    }
    // If the result contains an interrupt requiring approval, return it for further action
    if ("interrupt" in result) {
      return res.json({
        status: "ok",
        data: {
          kind: "needs_approval",
          interrupt: {
            threadId: result.interrupt.threadId,
            steps: result.interrupt.steps,
            prompt: "Approve the generated plan to execute or reject to cancel",
          },
        },
      });
    }
    // If the result contains neither a final outcome nor an interrupt, return an error
    return res.status(500).json({
      status: "error",
      error: "Some error occured",
    });
  } catch (e) {
    // If an error occurs while starting the agent run, return a 500 error with a descriptive message
    return res.status(500).json({
      status: "error",
      error: "Some error occured",
    });
  }
});

  // Route for approving an agent run
router.post("/approve", async (req, res) => {
  // Parse and validate the request body against the ApproveSchema
  // safeParse comes from the Zod library, which is used for schema validation
  // and it returns an object indicating whether the parsing was successful or not
  // The parsed object will have a 'success' property indicating if parsing was successful
  // and a 'data' property containing the parsed data if successful
  // This allows us to safely handle and validate incoming request data before processing it
  // This ensures that only valid and expected data is processed further//
  // so here is an exemple of safeParse returned result
  // {
  //   success: true,
  //   data: {
  //     threadId: "some-thread-id",
  //     approve: true
  //   }
  // }
  // and here is an example of a failed parse result
  // {
  //   success: false,
  //   error: "Error message describing what went wrong"
  // }
  
  const parsed = ApproveSchema.safeParse(req.body);
  // If parsing fails, return a 400 error with a descriptive message
  if (!parsed.success) {
    return res.status(400).json({
      status: "error",
      error: "Error while parsing input",
    });
  }

  // If parsing succeeds, attempt to resume the agent run
  try {
    // Extract the threadId and approval decision from the parsed request body
    const { threadId, approve } = parsed.data;
    // Resume the agent run with the provided threadId and approval decision
    const final = await resumeAgentRun({ threadId, approve });
    return res.json({ status: "ok", data: { kind: "final", final } });
  } catch (e) {
    // If an error occurs while resuming the agent run, return a 500 error with a descriptive message
    return res.status(500).json({
      status: "error",
      error: "Some error occured",
    });
  }
});

export default router;
