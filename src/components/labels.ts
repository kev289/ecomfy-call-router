import type { AgentStatus, AgentWorkState } from "../domain/agent-status";
import type { CallStatus } from "../domain/call-state";
import type { MissedOutcome } from "../domain/missed-offer";

export const CALL_STATUS_LABELS: Record<CallStatus, string> = {
  RECEIVED: "Recibida",
  QUEUED: "En cola",
  RINGING: "Timbrando",
  ASSIGNED: "Asignada, conectando",
  IN_PROGRESS: "En curso",
  COMPLETED: "Completada",
  NO_ANSWER: "Sin respuesta",
  ABANDONED: "Abandonada",
};

export const AGENT_STATUS_LABELS: Record<AgentStatus, string> = {
  disconnected: "Desconectado",
  available: "Disponible",
  busy: "Ocupado",
};

export const WORK_STATE_LABELS: Record<AgentWorkState, string> = {
  IDLE: "Disponible",
  PAUSED: "En pausa",
  CONNECTING: "Conectando",
  ON_CALL: "En llamada",
  WRAP_UP: "Cierre de llamada",
};

export const MISSED_OUTCOME_LABELS: Record<MissedOutcome, string> = {
  ringing: "Sigue sonando",
  requeued: "Volvió a la cola",
  taken: "La tomó otro agente",
  yours: "Sigue asignada a ti",
  abandoned: "El prospecto colgó",
  no_answer: "Quedó sin respuesta",
};
