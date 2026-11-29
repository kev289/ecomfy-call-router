import type { Prisma } from "../lib/generated/client";
import { prisma } from "../lib/prisma";

type ClaimInput = { offerId: string; agentId: string };

export type ClaimResult =
  | { outcome: "won"; callId: string; cancelledAgentIds: string[]; affectedCallIds: string[] }
  | { outcome: "already_taken" | "offer_not_available" | "agent_not_available" | "offer_not_found" };

type Rejection = Exclude<ClaimResult["outcome"], "won">;

class ClaimRejected extends Error {
  constructor(readonly outcome: Rejection) {
    super(outcome);
  }
}

export async function claimCall({ offerId, agentId }: ClaimInput): Promise<ClaimResult> {
  const offer = await prisma.callOffer.findUnique({ where: { id: offerId } });
  if (!offer || offer.agentId !== agentId) return { outcome: "offer_not_found" };

  try {
    return await prisma.$transaction((tx) => runClaim(tx, offerId, offer.callId, agentId), {
      isolationLevel: "ReadCommitted",
    });
  } catch (error) {
    if (error instanceof ClaimRejected) return { outcome: error.outcome };
    throw error;
  }
}

async function runClaim(
  tx: Prisma.TransactionClient,
  offerId: string,
  callId: string,
  agentId: string,
): Promise<ClaimResult> {
  const now = new Date();

  const call = await tx.call.updateMany({
    where: { id: callId, status: "RINGING", ringExpiresAt: { gt: now } },
    data: { status: "ASSIGNED", winnerAgentId: agentId, assignedAt: now },
  });
  if (call.count === 0) return explainLostCall(tx, offerId, callId, agentId);

  const agent = await tx.agent.updateMany({
    where: { id: agentId, isOnline: true, workState: "IDLE" },
    data: { workState: "CONNECTING" },
  });
  if (agent.count === 0) throw new ClaimRejected("agent_not_available");

  const locked = await lockPendingOffers(tx, callId, agentId);
  if (!locked.some((o) => o.id === offerId)) throw new ClaimRejected("offer_not_available");

  await tx.callOffer.update({
    where: { id: offerId },
    data: { status: "ACCEPTED", respondedAt: now },
  });

  const others = locked.filter((o) => o.id !== offerId);
  const sameCall = others.filter((o) => o.callId === callId);
  const otherCalls = others.filter((o) => o.callId !== callId);
  await cancelOffers(tx, sameCall, "call_taken");
  await cancelOffers(tx, otherCalls, "agent_busy");

  await tx.callEvent.create({ data: { callId, agentId, type: "CALL_ASSIGNED" } });

  return {
    outcome: "won",
    callId,
    cancelledAgentIds: sameCall.map((o) => o.agentId),
    affectedCallIds: otherCalls.map((o) => o.callId),
  };
}

type LockedOffer = { id: string; callId: string; agentId: string };

function lockPendingOffers(tx: Prisma.TransactionClient, callId: string, agentId: string) {
  return tx.$queryRaw<LockedOffer[]>`
    SELECT "id", "callId", "agentId" FROM "CallOffer"
    WHERE "status" = 'PENDING' AND ("callId" = ${callId} OR "agentId" = ${agentId})
    ORDER BY "id"
    FOR UPDATE`;
}

function cancelOffers(tx: Prisma.TransactionClient, offers: LockedOffer[], reason: string) {
  return tx.callOffer.updateMany({
    where: { id: { in: offers.map((o) => o.id) } },
    data: { status: "CANCELLED", reason },
  });
}

async function explainLostCall(
  tx: Prisma.TransactionClient,
  offerId: string,
  callId: string,
  agentId: string,
): Promise<ClaimResult> {
  const offer = await tx.callOffer.findUniqueOrThrow({
    where: { id: offerId },
    include: { call: true },
  });
  const { status, winnerAgentId } = offer.call;

  if (offer.status === "REJECTED" || offer.status === "EXPIRED") {
    return { outcome: "offer_not_available" };
  }
  if (winnerAgentId === agentId && (status === "ASSIGNED" || status === "IN_PROGRESS")) {
    return { outcome: "won", callId, cancelledAgentIds: [], affectedCallIds: [] };
  }
  const takenByOther =
    winnerAgentId !== agentId && ["ASSIGNED", "IN_PROGRESS", "COMPLETED"].includes(status);
  return { outcome: takenByOther ? "already_taken" : "offer_not_available" };
}
