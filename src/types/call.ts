export type CallStatus =
  | "RECEIVED"
  | "QUEUED"
  | "RINGING"
  | "ASSIGNED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "NO_ANSWER"
  | "ABANDONED";

export type ClaimResult =
  | { outcome: "won"; callId: string; cancelledAgentIds: string[]; affectedCallIds: string[] }
  | { outcome: "already_taken" | "offer_not_available" | "agent_not_available" | "offer_not_found" };
