import { agentStatus } from "../domain/agent-status";
import { text, textList } from "../lib/input";
import { prisma } from "../lib/prisma";
import { lockAgentPendingOffers } from "./locks";

export function createAgent(input: Record<string, unknown>) {
  return prisma.agent.create({
    data: {
      name: text(input.name, "name"),
      campaigns: textList(input.campaigns, "campaigns"),
      products: textList(input.products, "products"),
    },
  });
}

export async function listAgents() {
  const agents = await prisma.agent.findMany({ orderBy: { createdAt: "asc" } });
  return agents.map((agent) => ({
    ...agent,
    status: agentStatus(agent.isOnline, agent.workState),
  }));
}

export async function markReady(agentId: string) {
  const { count } = await prisma.agent.updateMany({
    where: { id: agentId, workState: "WRAP_UP" },
    data: { workState: "IDLE", wrapUpEndsAt: null },
  });
  return count === 1;
}

export function setPaused(agentId: string, paused: boolean) {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.agent.updateMany({
      where: { id: agentId, workState: paused ? "IDLE" : "PAUSED" },
      data: { workState: paused ? "PAUSED" : "IDLE" },
    });
    if (count === 0) return null;

    const offers = paused ? await lockAgentPendingOffers(tx, agentId) : [];
    await tx.callOffer.updateMany({
      where: { id: { in: offers.map((o) => o.id) } },
      data: { status: "EXPIRED", reason: "agent_paused" },
    });
    return offers.map((o) => o.callId);
  });
}
