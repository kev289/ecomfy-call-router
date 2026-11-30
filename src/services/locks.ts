import { Prisma } from "../lib/generated/client";

export type LockedOffer = { id: string; callId: string; agentId: string };

export function lockPendingOffers(tx: Prisma.TransactionClient, callId: string, agentId?: string) {
  const byAgent = agentId ? Prisma.sql`OR "agentId" = ${agentId}` : Prisma.empty;

  return tx.$queryRaw<LockedOffer[]>`
    SELECT "id", "callId", "agentId" FROM "CallOffer"
    WHERE "status" = 'PENDING' AND ("callId" = ${callId} ${byAgent})
    ORDER BY "id"
    FOR UPDATE`;
}

export function lockAgentPendingOffers(tx: Prisma.TransactionClient, agentId: string) {
  return tx.$queryRaw<LockedOffer[]>`
    SELECT "id", "callId", "agentId" FROM "CallOffer"
    WHERE "status" = 'PENDING' AND "agentId" = ${agentId}
    ORDER BY "id"
    FOR UPDATE`;
}

export async function lockCall(tx: Prisma.TransactionClient, callId: string) {
  await tx.$queryRaw`SELECT "id" FROM "Call" WHERE "id" = ${callId} FOR NO KEY UPDATE`;
  return tx.call.findUniqueOrThrow({ where: { id: callId } });
}

export async function lockEligibleAgents(
  tx: Prisma.TransactionClient,
  campaign: string,
  product: string,
  excludedIds: string[],
) {
  const agents = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Agent"
    WHERE "isOnline" AND "workState" = 'IDLE'
      AND ${campaign} = ANY("campaigns") AND ${product} = ANY("products")
    ORDER BY "id"
    FOR SHARE`;
  return agents.map((a) => a.id).filter((id) => !excludedIds.includes(id));
}
