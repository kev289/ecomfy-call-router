import { date, InvalidInput, text } from "@/lib/input";
import type { TelephonyEvent } from "@/types/telephony";

export const SIMULATOR = "simulator";

const REGISTERED_PROVIDERS = new Set([SIMULATOR]);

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
