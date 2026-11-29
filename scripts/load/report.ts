import type { PrismaClient } from "../../src/lib/generated/client";
import { summarize, tally } from "./stats";

const between = (from: Date | null | undefined, to: Date | null | undefined) =>
  from && to ? to.getTime() - from.getTime() : null;

const earliest = (dates: (Date | null)[]) =>
  dates.filter((d): d is Date => d !== null).sort((a, b) => a.getTime() - b.getTime())[0];

export async function readDatabase(prisma: PrismaClient) {
  const calls = await prisma.call.findMany({ include: { offers: true, events: true } });
  const offers = calls.flatMap((call) => call.offers);
  const assignments = calls.map((call) =>
    call.events.filter((e) => e.type === "CALL_ASSIGNED").sort((a, b) => a.id - b.id),
  );

  const timelines = new Map<string, { from: number; to: number }[]>();
  for (const call of calls) {
    if (!call.winnerAgentId || !call.assignedAt || !call.endedAt) continue;
    const spans = timelines.get(call.winnerAgentId) ?? [];
    spans.push({ from: call.assignedAt.getTime(), to: call.endedAt.getTime() });
    timelines.set(call.winnerAgentId, spans);
  }
  const overlaps = [...timelines.values()].flatMap((spans) =>
    spans.sort((a, b) => a.from - b.from).filter((s, i) => i > 0 && s.from < spans[i - 1]!.to),
  );

  return {
    calls: {
      total: calls.length,
      byStatus: tally(calls.map((c) => c.status)),
      endReasons: tally(calls.map((c) => c.endReason ?? "ninguna")),
      everAssigned: assignments.filter((a) => a.length > 0).length,
    },
    offers: {
      total: offers.length,
      delivered: offers.filter((o) => o.deliveredAt).length,
      byStatus: tally(offers.map((o) => o.status)),
    },
    invariants: {
      callsAssignedMoreThanOnce: assignments.filter((a) => a.length > 1).length,
      callsWithTwoAcceptedOffers: calls.filter(
        (c) => c.offers.filter((o) => o.status === "ACCEPTED").length > 1,
      ).length,
      agentsWithOverlappingCalls: overlaps.length,
    },
    latencyMs: {
      receivedToOffered: summarize(
        calls.map((c) => between(c.receivedAt, earliest(c.offers.map((o) => o.sentAt)))),
      ),
      offeredToDelivered: summarize(offers.map((o) => between(o.sentAt, o.deliveredAt))),
      receivedToFirstDelivery: summarize(
        calls.map((c) => between(c.receivedAt, earliest(c.offers.map((o) => o.deliveredAt)))),
      ),
      receivedToFirstAssignment: summarize(
        calls.map((c, i) => between(c.receivedAt, assignments[i]![0]?.createdAt)),
      ),
      assignedToConnected: summarize(calls.map((c) => between(c.assignedAt, c.connectedAt))),
    },
  };
}
