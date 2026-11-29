import { canTransition } from "../domain/call-state";
import { extendedDeadline } from "../domain/timing";
import type { Call, OfferStatus, Prisma } from "../lib/generated/client";
import { lockPendingOffers } from "./locks";

type Tx = Prisma.TransactionClient;

export async function closePendingOffers(tx: Tx, callId: string, status: OfferStatus, reason: string) {
  const offers = await lockPendingOffers(tx, callId);
  await tx.callOffer.updateMany({
    where: { id: { in: offers.map((o) => o.id) } },
    data: { status, reason },
  });
}

export async function closeCall(
  tx: Tx,
  call: Call,
  status: "NO_ANSWER" | "ABANDONED",
  reason: string,
) {
  if (!canTransition(call.status, status)) return;

  await tx.call.update({
    where: { id: call.id },
    data: { status, endReason: reason, endedAt: new Date(), ringExpiresAt: null },
  });
  await closePendingOffers(tx, call.id, status === "ABANDONED" ? "CANCELLED" : "EXPIRED", reason);
  await tx.callEvent.create({ data: { callId: call.id, type: `CALL_${status}`, data: { reason } } });
}

export async function requeueCall(tx: Tx, call: Call, prioritize: boolean, reason: string) {
  const now = new Date();
  const unassigned = { winnerAgentId: null, assignedAt: null };
  if (call.deadlineAt <= now) {
    await tx.call.update({ where: { id: call.id }, data: unassigned });
    return closeCall(tx, call, "NO_ANSWER", reason);
  }
  if (!canTransition(call.status, "QUEUED")) return;

  const extend = prioritize && !call.deadlineExtended;
  await tx.call.update({
    where: { id: call.id },
    data: {
      status: "QUEUED",
      ringExpiresAt: null,
      ...unassigned,
      isPriority: call.isPriority || prioritize,
      deadlineAt: extend ? extendedDeadline(call.deadlineAt, now) : call.deadlineAt,
      deadlineExtended: call.deadlineExtended || extend,
    },
  });
  await tx.callEvent.create({ data: { callId: call.id, type: "CALL_REQUEUED", data: { reason } } });
}
