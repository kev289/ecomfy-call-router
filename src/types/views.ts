import type { agentView, monitorView } from "@/services/views.service";

export type MissedOutcome = "ringing" | "requeued" | "taken" | "yours" | "abandoned" | "no_answer";

export type MissedOffer = {
  callId: string;
  fromNumber: string;
  campaign: string;
  product: string;
  outcome: MissedOutcome;
};

// se derivan de lo que devuelven las consultas, así no se desincronizan
export type AgentView = NonNullable<Awaited<ReturnType<typeof agentView>>>;
export type MonitorView = Awaited<ReturnType<typeof monitorView>>;
