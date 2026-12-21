"use client";
import AgentForm from "@/components/task-agent/AgentForm";
import RunLogs from "@/components/task-agent/RunLogs";
import { approveAgent, startAgent } from "@/lib/api";
import { FinalView, InterruptView } from "@/lib/types";
import { useState } from "react";

export default function AgentPage() {
  const [loading, setLoading] = useState(false);
  const [interrupt, setInterrupt] = useState<InterruptView | null>(null);
  const [final, setFinal] = useState<FinalView | null>(null);
  const [threadId, setThreadId] = useState<string | null>(null);

  // Function to handle starting the agent with the given input
  async function handleAgentStart(input: string) {
    // Reset the state before starting a new agent run
    setLoading(true);
    setFinal(null);
    setInterrupt(null);
    setThreadId(null);
    // Start the agent with the provided input
    try {
      // Call the API to start the agent
      const res = await startAgent(input);
      // Handle the response from the API
      // Check if the API returned an error status
      // If the API returned an error, throw an exception to be caught below
      if (res.status === "error") throw new Error(res.error);
      // Check if the agent needs approval or has reached a final state
      // If the agent needs approval, set the interrupt state
      if (res.data?.kind === "needs_approval") {
        setThreadId(res.data.interrupt.threadId);
        setInterrupt(res.data.interrupt);
        // Return early as we are waiting for user approval
      } else if (res.data?.kind === "final") {
        setFinal(res.data?.final);
        // Return early as we have reached the final state
      } else {
        throw new Error("Some error occured");
      }
    } catch (e: any) {
      // Handle any errors that occurred during the agent start process
      setFinal({
        status: "cancelled",
        message: e?.message ?? "Failed to start agent run",
      });
    } finally {
      // Reset the loading state regardless of success or failure
      setLoading(false);
    }
  }

  // Function to handle user approval of the agent's interrupt
  async function handleOnApprove() {
    if (!threadId) return;
    setLoading(true);
    // Call the API to approve the agent's interrupt
    try {
      const res = await approveAgent(threadId, true);
      // Check if the API returned an error status
      // If the API returned an error, throw an exception to be caught below
      if (res.status === "error") throw new Error(res.error);
      setInterrupt(null);
      setFinal(res.data?.final ?? null);
    } catch (e: any) { // Handle any errors that occurred during the approval process
      setFinal({
        status: "cancelled",
        message: e?.message ?? "Failed to approve the flow",
      });
    } finally { // Reset the loading state regardless of success or failure
      setLoading(false);
    }
  }

  // Function to handle user rejection of the agent's interrupt
  // Calls the API to reject the agent's interrupt and handles the response
  // Handles the rejection of the agent's interrupt and updates the state accordingly
  async function handleOnReject() {
    if (!threadId) return;
    setLoading(true);
    // Call the API to reject the agent's interrupt
    try {
      // Call the API to reject the agent's interrupt and check for errors
      const res = await approveAgent(threadId, false);
      if (res.status === "error") throw new Error(res.error);
      setInterrupt(null);
      setFinal(res.data?.final ?? null);
    } catch (e: any) {
      setFinal({
        status: "cancelled",
        message: e?.message ?? "Failed to reject the flow",
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen">
      <div className="max-w-5xl mx-auto space-y-6 py-8">
        <div className="text-center mb-8 space-y-2">
          <h1 className="text-4xl font-bold text-cyan-700">
            LangGraph Task Agent
          </h1>
          <p className="text-muted-foreground text-lg">
            AL-Powered task planning and execution with human-in-the-loop
          </p>
        </div>
        <AgentForm disabled={loading} onStart={handleAgentStart} />
        <RunLogs
          interrupt={interrupt}
          final={final}
          loading={loading}
          onApprove={handleOnApprove}
          onReject={handleOnReject}
        />
      </div>
    </main>
  );
}
