import { canTransition } from "../domain/call-state";
import { wrapUpEnd } from "../domain/timing";
import type { Call, Prisma } from "../lib/generated/client";
import { prisma } from "../lib/prisma";
import type { CallProgressEvent, FailureReason } from "../providers/telephony";
import { closeCall, requeueCall } from "./call-outcomes";
import { recordOnce } from "./intake.service";
import { lockCall } from "./locks";

type Tx = Prisma.TransactionClient;

export async function applyCallProgress(event: CallProgressEvent) {
  const found = await prisma.call.findUnique({
    where: {
      provider_providerCallId: {
        provider: event.provider,
        providerCallId: event.providerCallId,
      },
    },
  });
  if (!found) return { result: "unknown_call" as const };

  return prisma.$transaction(async (tx) => {
    const call = await lockCall(tx, found.id);
    if (!(await recordOnce(tx, event))) return { result: "duplicate" as const, callId: call.id };

    const applied =
      event.type === "call.connected"
        ? await connected(tx, call)
        : event.type === "call.ended"
          ? await ended(tx, call)
          : await failed(tx, call, event.reason);

    return { result: applied ? ("applied" as const) : ("ignored" as const), callId: call.id };
  });
}

async function connected(tx: Tx, call: Call) {
  if (!canTransition(call.status, "IN_PROGRESS")) return false;

  await tx.call.update({
    where: { id: call.id },
    data: { status: "IN_PROGRESS", connectedAt: new Date() },
  });
  await moveWinner(tx, call, "CONNECTING", "ON_CALL");
  await tx.callEvent.create({ data: { callId: call.id, type: "CALL_CONNECTED" } });
  return true;
}

async function ended(tx: Tx, call: Call) {
  if (canTransition(call.status, "COMPLETED")) {
    await tx.call.update({
      where: { id: call.id },
      data: { status: "COMPLETED", endedAt: new Date() },
    });
    await moveWinner(tx, call, "ON_CALL", "WRAP_UP");
    await tx.callEvent.create({ data: { callId: call.id, type: "CALL_COMPLETED" } });
    return true;
  }
  if (!canTransition(call.status, "ABANDONED")) return false;

  await moveWinner(tx, call, "CONNECTING", "IDLE");
  await closeCall(tx, call, "ABANDONED", "prospect_hangup");
  return true;
}

async function failed(tx: Tx, call: Call, reason: FailureReason) {
  if (call.status !== "ASSIGNED" || !call.winnerAgentId) return false;

  await moveWinner(tx, call, "CONNECTING", "IDLE");
  await tx.callOffer.updateMany({
    where: { callId: call.id, agentId: call.winnerAgentId, status: "ACCEPTED" },
    data: { reason },
  });
  await tx.callEvent.create({
    data: { callId: call.id, agentId: call.winnerAgentId, type: "CALL_FAILED", data: { reason } },
  });
  await requeueCall(tx, call, true, reason);
  return true;
}

async function moveWinner(
  tx: Tx,
  call: Call,
  from: "CONNECTING" | "ON_CALL",
  to: "ON_CALL" | "WRAP_UP" | "IDLE",
) {
  if (!call.winnerAgentId) return;

  await tx.agent.updateMany({
    where: { id: call.winnerAgentId, workState: from },
    data: { workState: to, wrapUpEndsAt: to === "WRAP_UP" ? wrapUpEnd(new Date()) : null },
  });
}
