const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

// API functions for interacting with the agent backend
// this is not running on the server, it is running on the client side because it is part of the frontend code 
// and is not declared on the server side like the backend routes in next.js 
export async function startAgent(input: string) {
  const res = await fetch(`${BASE}/agent`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ input }),
  });

  if (!res.ok) throw new Error(`Start agent failed: ${res.status}`);

// The returned JSON will have a status indicating success or error, 
// and optionally data or error message
  return res.json() as Promise<{
    status: "ok" | "error";
    data?:
      | { kind: "final"; final: any }
      | {
          kind: "needs_approval";
          interrupt: {
            threadId: string;
            steps: string[];
            prompt: string;
          };
        };
    error?: string;
  }>;
}

// API function for approving an agent step
export async function approveAgent(threadId: string, approve: boolean) {
  const res = await fetch(`${BASE}/agent/approve`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ threadId, approve }),
  });

  if (!res.ok) throw new Error(`Approve step failed: ${res.status}`);

  return res.json() as Promise<{
    status: "ok" | "error";
    data?: { kind: "final"; final: any };
    error?: string;
  }>;
}
