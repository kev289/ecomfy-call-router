import { randomUUID } from "node:crypto";
import { prisma } from "../../src/lib/prisma";
import type { Prisma } from "../../src/lib/generated/client";

export function createScenario() {
  const agentIds: string[] = [];
  const callIds: string[] = [];

  async function createAgents(count: number, data: Partial<Prisma.AgentCreateInput> = {}) {
    const agents = await Promise.all(
      Array.from({ length: count }, (_, i) =>
        prisma.agent.create({ data: { name: `Test ${i + 1}`, isOnline: true, ...data } }),
      ),
    );
    agentIds.push(...agents.map((agent) => agent.id));
    return agents;
  }

  async function createRingingCall(
    agents: { id: string }[],
    data: Partial<Prisma.CallCreateInput> = {},
  ) {
    const call = await prisma.call.create({
      data: {
        provider: "test",
        providerCallId: randomUUID(),
        fromNumber: "+15550000000",
        campaign: "test",
        product: "test",
        status: "RINGING",
        deadlineAt: new Date(Date.now() + 45_000),
        ringExpiresAt: new Date(Date.now() + 20_000),
        providerCreatedAt: new Date(),
        offers: { create: agents.map((agent) => ({ agentId: agent.id, round: 1 })) },
        ...data,
      },
      include: { offers: true },
    });
    callIds.push(call.id);

    function offerFor(agent: { id: string }) {
      const offer = call.offers.find((o) => o.agentId === agent.id)!;
      return { offerId: offer.id, agentId: agent.id };
    }

    return { id: call.id, offerFor };
  }

  async function cleanup() {
    await prisma.call.deleteMany({ where: { id: { in: callIds.splice(0) } } });
    await prisma.agent.deleteMany({ where: { id: { in: agentIds.splice(0) } } });
  }

  return { createAgents, createRingingCall, cleanup };
}
