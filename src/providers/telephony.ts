import { date, InvalidInput, text } from "../lib/input";

export const SIMULATOR = "simulator";

const REGISTERED_PROVIDERS = new Set([SIMULATOR]);

export type FailureReason = "connection_failed" | "agent_disconnected";

type EventBase = {
  provider: string;
  eventId: string;
  providerCallId: string;
  occurredAt: Date;
};

export type IncomingCallEvent = EventBase & {
  type: "call.incoming";
  from: string;
  campaign: string;
  product: string;
};

export type CallProgressEvent = EventBase &
  (
    | { type: "call.connected" }
    | { type: "call.ended" }
    | { type: "call.failed"; reason: FailureReason }
  );

export type TelephonyEvent = IncomingCallEvent | CallProgressEvent;

export interface TelephonyProvider {
  connect(providerCallId: string): void;
  hangup(providerCallId: string): void;
  cancel(providerCallId: string, reason: FailureReason): void;
  resume(providerCallId: string, connected: boolean): void;
}

export function parseTelephonyEvent(body: Record<string, unknown>): TelephonyEvent {
  const base = {
    provider: text(body.provider, "provider"),
    eventId: text(body.eventId, "eventId"),
    providerCallId: text(body.providerCallId, "providerCallId"),
    occurredAt: date(body.occurredAt, "occurredAt"),
  };
  if (!REGISTERED_PROVIDERS.has(base.provider)) {
    throw new InvalidInput("provider no está registrado");
  }

  switch (body.type) {
    case "call.incoming":
      return {
        ...base,
        type: body.type,
        from: text(body.from, "from"),
        campaign: text(body.campaign, "campaign"),
        product: text(body.product, "product"),
      };
    case "call.connected":
    case "call.ended":
      return { ...base, type: body.type };
    case "call.failed":
      if (body.reason !== "connection_failed" && body.reason !== "agent_disconnected") {
        throw new InvalidInput("reason no es válido");
      }
      return { ...base, type: body.type, reason: body.reason };
    default:
      throw new InvalidInput("type no es válido");
  }
}
