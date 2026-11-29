export type CallStatus =
  | "RECEIVED"
  | "QUEUED"
  | "RINGING"
  | "ASSIGNED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "NO_ANSWER"
  | "ABANDONED";

export const CALL_TRANSITIONS: Record<CallStatus, readonly CallStatus[]> = {
  RECEIVED: ["RINGING", "QUEUED", "NO_ANSWER", "ABANDONED"],
  QUEUED: ["RINGING", "NO_ANSWER", "ABANDONED"],
  RINGING: ["ASSIGNED", "QUEUED", "NO_ANSWER", "ABANDONED"],
  ASSIGNED: ["IN_PROGRESS", "QUEUED", "NO_ANSWER", "ABANDONED"],
  IN_PROGRESS: ["COMPLETED"],
  COMPLETED: [],
  NO_ANSWER: [],
  ABANDONED: [],
};

export const canTransition = (from: CallStatus, to: CallStatus) =>
  CALL_TRANSITIONS[from].includes(to);

export const isTerminal = (status: CallStatus) => CALL_TRANSITIONS[status].length === 0;
