import type { CallStatus } from "./call-state";

export type MissedOutcome = "ringing" | "requeued" | "taken" | "yours" | "abandoned" | "no_answer";

type MissedCall = { status: CallStatus; winnerAgentId: string | null };

export function missedOutcome(call: MissedCall, offerPending: boolean, agentId: string) {
  if (call.status === "ABANDONED") return "abandoned";
  if (call.status === "NO_ANSWER") return "no_answer";
  if (call.winnerAgentId === agentId) return "yours";
  if (call.winnerAgentId) return "taken";
  return call.status === "RINGING" && offerPending ? "ringing" : "requeued";
}
