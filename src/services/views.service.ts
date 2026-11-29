import { Prisma, type Call } from "../lib/generated/client";
import { prisma } from "../lib/prisma";
import { listAgents } from "./agents.service";

const elapsed = (from: Date | null, to: Date | null) =>
  from && to ? to.getTime() - from.getTime() : null;

const RING_END_EVENTS = ["CALL_ASSIGNED", "CALL_REQUEUED", "CALL_NO_ANSWER", "CALL_ABANDONED"];

type TimelineEvent = { type: string; createdAt: Date };

function lastRingEnd(events: TimelineEvent[]) {
  let end: Date | null = null;
  for (const event of events) {
    if (event.type === "CALL_OFFERED") end = null;
    else if (RING_END_EVENTS.includes(event.type)) end ??= event.createdAt;
  }
  return end;
}

function callTimes(call: Call, events: TimelineEvent[]) {
  const firstAssignment = events.find((e) => e.type === "CALL_ASSIGNED")?.createdAt ?? null;
  const ringEnd = lastRingEnd(events) ?? (call.status === "RINGING" ? new Date() : null);
  return {
    firstAssignmentMs: elapsed(call.receivedAt, firstAssignment),
    ringMs: elapsed(call.ringStartedAt, ringEnd),
    connectMs: elapsed(call.assignedAt, call.connectedAt),
  };
}

export async function agentViews(agentIds: string[]) {
  const [agents, offers, currentCalls] = await Promise.all([
    prisma.agent.findMany({
      where: { id: { in: agentIds } },
      select: { id: true, name: true, isOnline: true, workState: true },
    }),
    prisma.callOffer.findMany({
      where: { agentId: { in: agentIds }, status: "PENDING", call: { status: "RINGING" } },
      select: {
        id: true,
        agentId: true,
        deliveredAt: true,
        call: {
          select: {
            providerCallId: true,
            fromNumber: true,
            campaign: true,
            product: true,
            isPriority: true,
            ringExpiresAt: true,
          },
        },
      },
      orderBy: [{ call: { isPriority: "desc" } }, { call: { receivedAt: "asc" } }],
    }),
    prisma.call.findMany({
      where: { winnerAgentId: { in: agentIds }, status: { in: ["ASSIGNED", "IN_PROGRESS"] } },
      select: {
        id: true,
        winnerAgentId: true,
        status: true,
        fromNumber: true,
        campaign: true,
        product: true,
        assignedAt: true,
      },
    }),
  ]);

  const offersByAgent = new Map<string, Omit<(typeof offers)[number], "agentId">[]>();
  for (const { agentId, ...offer } of offers) {
    const list = offersByAgent.get(agentId);
    if (list) list.push(offer);
    else offersByAgent.set(agentId, [offer]);
  }

  return new Map(
    agents.map((agent) => [
      agent.id,
      {
        agent,
        offers: offersByAgent.get(agent.id) ?? [],
        currentCall: currentCalls.find((call) => call.winnerAgentId === agent.id) ?? null,
      },
    ]),
  );
}

export async function agentView(agentId: string) {
  return (await agentViews([agentId])).get(agentId) ?? null;
}

export async function monitorView() {
  const [calls, agents, byStatus, everAssigned, assignment, offers] = await Promise.all([
    prisma.call.findMany({
      orderBy: { receivedAt: "desc" },
      take: 50,
      include: {
        winner: { select: { name: true } },
        events: {
          where: { type: { in: ["CALL_OFFERED", ...RING_END_EVENTS] } },
          select: { type: true, createdAt: true },
          orderBy: { id: "asc" },
        },
      },
    }),
    listAgents(),
    prisma.call.groupBy({ by: ["status"], _count: true }),
    prisma.call.count({ where: { events: { some: { type: "CALL_ASSIGNED" } } } }),
    prisma.$queryRaw<{ ms: number | null }[]>`
      SELECT (AVG(EXTRACT(EPOCH FROM (first."at" - c."receivedAt"))) * 1000)::float AS ms
      FROM "Call" c
      JOIN (
        SELECT "callId", MIN("createdAt") AS "at" FROM "CallEvent"
        WHERE "type" = 'CALL_ASSIGNED' GROUP BY "callId"
      ) first ON first."callId" = c."id"`,
    prisma.callOffer.findMany({
      distinct: ["agentId", "callId"],
      select: { agentId: true, callId: true },
    }),
  ]);
  const accepted = await prisma.callOffer.groupBy({
    by: ["agentId"],
    where: { status: "ACCEPTED" },
    _count: true,
  });

  const count = (...statuses: Call["status"][]) =>
    byStatus
      .filter((row) => statuses.includes(row.status))
      .reduce((total, row) => total + row._count, 0);

  return {
    indicators: {
      incoming: count(...byStatus.map((row) => row.status)),
      distributing: count("RECEIVED", "QUEUED", "RINGING"),
      everAssigned,
      unanswered: count("NO_ANSWER"),
      abandoned: count("ABANDONED"),
      availableAgents: agents.filter((a) => a.status === "available").length,
      busyAgents: agents.filter((a) => a.status === "busy").length,
      avgFirstAssignmentMs: assignment[0]?.ms ?? null,
    },
    calls: calls.map(({ events, ...call }) => ({ ...call, ...callTimes(call, events) })),
    agents: agents.map((agent) => ({
      ...agent,
      received: offers.filter((o) => o.agentId === agent.id).length,
      accepted: accepted.find((row) => row.agentId === agent.id)?._count ?? 0,
    })),
  };
}

export type AgentView = NonNullable<Awaited<ReturnType<typeof agentView>>>;
export type MonitorView = Awaited<ReturnType<typeof monitorView>>;

export async function markDelivered(agentId: string, offerIds: string[]) {
  if (offerIds.length === 0) return;

  await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "CallOffer"
      WHERE "id" IN (${Prisma.join(offerIds)}) AND "agentId" = ${agentId} AND "deliveredAt" IS NULL
      ORDER BY "id"
      FOR UPDATE`;
    await tx.callOffer.updateMany({
      where: { id: { in: locked.map((o) => o.id) } },
      data: { deliveredAt: new Date() },
    });
  });
}
