import { prisma } from "../lib/prisma";
import { SimulatedProvider } from "../providers/simulated.provider";
import type { TelephonyEvent, TelephonyProvider } from "../providers/telephony";
import { notifyAgent, publishChange } from "../realtime/bus";
import { markReady, setPaused } from "./agents.service";
import { applyCallProgress } from "./call-progress.service";
import { claimCall } from "./claim-call.service";
import { requestDispatch } from "./dispatcher";
import { expireCall, rejectOffer, settleCall } from "./distribution.service";
import { receiveCall } from "./intake.service";
import { markDisconnected, takeMissedOffers } from "./missed-offers.service";

const globalForTelephony = globalThis as unknown as { telephony?: TelephonyProvider };

const telephony = (globalForTelephony.telephony ??= new SimulatedProvider(handleTelephonyEvent, {
  connectMs: Number(process.env.SIM_CONNECT_MS ?? 1500),
  autoEndMs: Number(process.env.SIM_CALL_MS ?? 0) || undefined,
}));

export async function handleTelephonyEvent(event: TelephonyEvent) {
  if (event.type === "call.incoming") {
    const received = await receiveCall(event);
    if (received.result === "created") {
      publishChange();
      void requestDispatch();
    }
    return received;
  }

  const progress = await applyCallProgress(event);
  if (progress.result === "applied") {
    publishChange();
    void requestDispatch();
  }
  return progress;
}

export async function acceptOffer(offerId: string, agentId: string) {
  const result = await claimCall({ offerId, agentId });
  if (result.outcome !== "won") return result;

  const call = await prisma.call.findUniqueOrThrow({ where: { id: result.callId } });
  if (call.status === "ASSIGNED") telephony.connect(call.providerCallId);

  for (const loser of result.cancelledAgentIds) {
    notifyAgent(loser, { type: "offer_taken", callId: result.callId });
  }
  for (const callId of new Set(result.affectedCallIds)) {
    await settleCall(callId);
  }
  publishChange();
  void requestDispatch();
  return result;
}

export async function declineOffer(offerId: string, agentId: string) {
  const rejected = await rejectOffer(offerId, agentId);
  if (rejected) {
    publishChange();
    void requestDispatch();
  }
  return rejected;
}

export async function hangupCall(callId: string, agentId?: string) {
  const call = await prisma.call.findUnique({ where: { id: callId } });
  if (!call || call.endedAt) return false;
  if (agentId && (call.winnerAgentId !== agentId || call.status !== "IN_PROGRESS")) return false;

  telephony.hangup(call.providerCallId);
  return true;
}

export async function agentReady(agentId: string) {
  const ready = await markReady(agentId);
  if (ready) {
    publishChange();
    void requestDispatch();
  }
  return ready;
}

export async function pauseAgent(agentId: string, paused: boolean) {
  const callIds = await setPaused(agentId, paused);
  if (!callIds) return false;

  for (const callId of new Set(callIds)) {
    await settleCall(callId);
  }
  publishChange();
  void requestDispatch();
  return true;
}

export async function connectAgent(agentId: string) {
  await prisma.agent.update({ where: { id: agentId }, data: { isOnline: true } });
  const missed = await takeMissedOffers(agentId);
  if (missed.length > 0) notifyAgent(agentId, { type: "missed_offers", offers: missed });
  publishChange();
  void requestDispatch();
}

export async function disconnectAgent(agentId: string) {
  await prisma.agent.updateMany({ where: { id: agentId }, data: { isOnline: false } });
  await markDisconnected(agentId);

  const offers = await prisma.callOffer.findMany({ where: { agentId, status: "PENDING" } });
  for (const { callId } of offers) {
    await settleCall(callId);
  }
  await cancelOrphanedAssignments();
  publishChange();
  void requestDispatch();
}

async function cancelOrphanedAssignments() {
  const calls = await prisma.call.findMany({
    where: { status: "ASSIGNED", winner: { isOnline: false } },
  });
  for (const call of calls) {
    telephony.cancel(call.providerCallId, "agent_disconnected");
  }
}

export async function recoverAfterRestart() {
  await prisma.agent.updateMany({ data: { isOnline: false } });
  await markDisconnected();

  const calls = await prisma.call.findMany({
    where: { status: { in: ["ASSIGNED", "IN_PROGRESS"] } },
    select: { providerCallId: true, status: true },
  });
  for (const call of calls) {
    telephony.resume(call.providerCallId, call.status === "IN_PROGRESS");
  }
}

export async function sweep() {
  const now = new Date();
  let changed = false;

  const expired = await prisma.call.findMany({
    where: {
      OR: [
        { status: "RINGING", ringExpiresAt: { lte: now } },
        { status: { in: ["RECEIVED", "QUEUED"] }, deadlineAt: { lte: now } },
      ],
    },
    select: { id: true },
  });
  for (const { id } of expired) {
    changed = (await expireCall(id)) || changed;
  }

  const orphaned = await prisma.call.findMany({
    where: { status: "RINGING", offers: { none: { status: "PENDING", agent: { isOnline: true } } } },
    select: { id: true },
  });
  for (const { id } of orphaned) {
    changed = (await settleCall(id)) || changed;
  }

  const rested = await prisma.agent.updateMany({
    where: { workState: "WRAP_UP", wrapUpEndsAt: { lte: now } },
    data: { workState: "IDLE", wrapUpEndsAt: null },
  });
  await cancelOrphanedAssignments();

  if (changed || rested.count > 0) publishChange();
  void requestDispatch();
}
