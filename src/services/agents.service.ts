import { agentStatus } from "../domain/agent-status";
import { text, textList } from "../lib/input";
import { prisma } from "../lib/prisma";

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
