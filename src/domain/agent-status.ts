import type { AgentStatus, AgentWorkState } from "@/types/agent";

export function agentStatus(isOnline: boolean, workState: AgentWorkState): AgentStatus {
  if (!isOnline) return "disconnected";
  return workState === "IDLE" ? "available" : "busy";
}
