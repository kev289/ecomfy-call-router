export type AgentWorkState = "IDLE" | "PAUSED" | "CONNECTING" | "ON_CALL" | "WRAP_UP";

export type AgentStatus = "disconnected" | "available" | "busy";

export function agentStatus(isOnline: boolean, workState: AgentWorkState): AgentStatus {
  if (!isOnline) return "disconnected";
  return workState === "IDLE" ? "available" : "busy";
}
