import { searchDeadline } from "@/domain/timing";
import { prisma } from "@/lib/prisma";
import type { Tx } from "@/types/database";
import type { IncomingCallEvent, TelephonyEvent } from "@/types/telephony";

export async function recordOnce(tx: Tx, event: TelephonyEvent) {
  const { count } = await tx.providerEvent.createMany({
    data: { provider: event.provider, providerEventId: event.eventId, type: event.type },
    skipDuplicates: true,
  });
  return count === 1;
}

export function receiveCall(event: IncomingCallEvent) {
  const key = { provider: event.provider, providerCallId: event.providerCallId };

  return prisma.$transaction(async (tx) => {
    const isNewEvent = await recordOnce(tx, event);
    const receivedAt = new Date();
    const created = isNewEvent
      ? await tx.call.createMany({
          data: {
            ...key,
            fromNumber: event.from,
            campaign: event.campaign,
            product: event.product,
            providerCreatedAt: event.occurredAt,
            receivedAt,
            deadlineAt: searchDeadline(receivedAt),
          },
          skipDuplicates: true,
        })
      : { count: 0 };

    const call = await tx.call.findUniqueOrThrow({ where: { provider_providerCallId: key } });
    if (created.count === 0) return { result: "duplicate" as const, callId: call.id };

    await tx.callEvent.create({ data: { callId: call.id, type: "CALL_RECEIVED" } });
    return { result: "created" as const, callId: call.id };
  });
}
