import type { Call } from "../lib/generated/client";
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

export async function agentView(agentId: string) {
  const agent = await prisma.agent.findUnique({ where: { id: agentId } });
  if (!agent) return null;

  const offers = await prisma.callOffer.findMany({
    where: { agentId, status: "PENDING", call: { status: "RINGING" } },
    include: { call: true },
    orderBy: [{ call: { isPriority: "desc" } }, { call: { receivedAt: "asc" } }],
  });
  const currentCall = await prisma.call.findFirst({
    where: { winnerAgentId: agentId, status: { in: ["ASSIGNED", "IN_PROGRESS"] } },
  });

  return { agent, offers, currentCall };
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
  await prisma.callOffer.updateMany({
    where: { id: { in: offerIds }, agentId, deliveredAt: null },
    data: { deliveredAt: new Date() },
  });
}
