import { ringExpiry } from "../domain/timing";
import { prisma } from "../lib/prisma";
import { closeCall, closePendingOffers, requeueCall } from "./call-outcomes";
import { lockCall, lockEligibleAgents } from "./locks";

export function offerCall(callId: string) {
  return prisma.$transaction(async (tx) => {
    const call = await lockCall(tx, callId);
    if (call.status !== "RECEIVED" && call.status !== "QUEUED") return false;

    const now = new Date();
    if (call.deadlineAt <= now) {
      await closeCall(tx, call, "NO_ANSWER", "search_timeout");
      return true;
    }

    const excluded = await tx.callOffer.findMany({
      where: { callId, OR: [{ status: "REJECTED" }, { reason: "connection_failed" }] },
    });
    const agentIds = await lockEligibleAgents(
      tx,
      call.campaign,
      call.product,
      excluded.map((o) => o.agentId),
    );

    if (agentIds.length === 0) {
      if (call.status === "QUEUED") return false;
      await tx.call.update({ where: { id: callId }, data: { status: "QUEUED" } });
      await tx.callEvent.create({ data: { callId, type: "CALL_QUEUED" } });
      return true;
    }

    const last = await tx.callOffer.aggregate({ where: { callId }, _max: { round: true } });
    const round = (last._max.round ?? 0) + 1;

    await tx.call.update({
      where: { id: callId },
      data: {
        status: "RINGING",
        ringStartedAt: now,
        ringExpiresAt: ringExpiry(now, call.deadlineAt),
      },
    });
    await tx.callOffer.createMany({
      data: agentIds.map((agentId) => ({ callId, agentId, round, sentAt: now })),
    });
    await tx.callEvent.create({
      data: { callId, type: "CALL_OFFERED", data: { round, agentIds }, createdAt: now },
    });
    return true;
  });
}

export function settleCall(callId: string) {
  return prisma.$transaction(async (tx) => {
    const call = await lockCall(tx, callId);
    if (call.status !== "RINGING") return false;

    const pending = await tx.callOffer.findMany({
      where: { callId, status: "PENDING" },
      include: { agent: true },
    });
    if (pending.some((o) => o.agent.isOnline)) return false;

    const disconnected = pending.length > 0;
    const reason = disconnected ? "agents_disconnected" : "no_pending_offers";
    await closePendingOffers(tx, callId, "EXPIRED", reason);
    await requeueCall(tx, call, disconnected, reason);
    return true;
  });
}

export async function rejectOffer(offerId: string, agentId: string) {
  const offer = await prisma.callOffer.findUnique({ where: { id: offerId } });
  if (!offer || offer.agentId !== agentId) return false;

  const rejected = await prisma.$transaction(async (tx) => {
    const call = await lockCall(tx, offer.callId);
    if (call.status !== "RINGING") return false;

    const { count } = await tx.callOffer.updateMany({
      where: { id: offerId, status: "PENDING" },
      data: { status: "REJECTED", respondedAt: new Date() },
    });
    if (count === 0) return false;

    await tx.callEvent.create({ data: { callId: call.id, agentId, type: "OFFER_REJECTED" } });
    return true;
  });

  if (rejected) await settleCall(offer.callId);
  return rejected;
}

export function expireCall(callId: string) {
  return prisma.$transaction(async (tx) => {
    const call = await lockCall(tx, callId);
    const now = new Date();
    const ringExpired =
      call.status === "RINGING" && call.ringExpiresAt !== null && call.ringExpiresAt <= now;
    const searching = call.status === "RECEIVED" || call.status === "QUEUED";
    const searchExpired = searching && call.deadlineAt <= now;
    if (!ringExpired && !searchExpired) return false;

    await closeCall(tx, call, "NO_ANSWER", ringExpired ? "ring_timeout" : "search_timeout");
    return true;
  });
}

export async function dispatchQueue(onOffered?: () => void) {
  const idle = await prisma.agent.count({ where: { isOnline: true, workState: "IDLE" } });
  const waiting = await prisma.call.findMany({
    where: { status: { in: idle > 0 ? ["RECEIVED", "QUEUED"] : ["RECEIVED"] } },
    orderBy: [{ isPriority: "desc" }, { receivedAt: "asc" }],
    select: { id: true },
  });

  let changed = false;
  for (const { id } of waiting) {
    try {
      if (!(await offerCall(id))) continue;
      changed = true;
      onOffered?.();
    } catch (error) {
      console.error("No se pudo distribuir", id, error);
    }
  }
  return changed;
}
