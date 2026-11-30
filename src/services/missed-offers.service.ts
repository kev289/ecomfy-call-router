import { missedOutcome, type MissedOutcome } from "../domain/missed-offer";
import { Prisma } from "../lib/generated/client";
import { prisma } from "../lib/prisma";

export type MissedOffer = {
  callId: string;
  fromNumber: string;
  campaign: string;
  product: string;
  outcome: MissedOutcome;
};

export function markDisconnected(agentId?: string) {
  const byAgent = agentId ? Prisma.sql`AND o."agentId" = ${agentId}` : Prisma.empty;

  return prisma.$executeRaw`
    UPDATE "CallOffer" SET "disconnectedAt" = ${new Date()}
    WHERE "id" IN (
      SELECT o."id" FROM "CallOffer" o JOIN "Call" c ON c."id" = o."callId"
      WHERE (o."status" = 'PENDING'
        OR (o."status" = 'ACCEPTED' AND c."status" = 'ASSIGNED' AND c."winnerAgentId" = o."agentId"))
        ${byAgent}
      ORDER BY o."id"
      FOR UPDATE OF o)`;
}

export async function takeMissedOffers(agentId: string): Promise<MissedOffer[]> {
  const offers = await prisma.$queryRaw<{ callId: string; status: string }[]>`
    UPDATE "CallOffer" SET "disconnectedAt" = NULL
    WHERE "id" IN (
      SELECT "id" FROM "CallOffer"
      WHERE "agentId" = ${agentId} AND "disconnectedAt" IS NOT NULL
      ORDER BY "id"
      FOR UPDATE)
    RETURNING "callId", "status"`;
  if (offers.length === 0) return [];

  const calls = await prisma.call.findMany({
    where: { id: { in: offers.map((o) => o.callId) } },
    orderBy: { receivedAt: "asc" },
  });
  return calls.map((call) => ({
    callId: call.id,
    fromNumber: call.fromNumber,
    campaign: call.campaign,
    product: call.product,
    outcome: missedOutcome(
      call,
      offers.some((o) => o.callId === call.id && o.status === "PENDING"),
      agentId,
    ),
  }));
}
