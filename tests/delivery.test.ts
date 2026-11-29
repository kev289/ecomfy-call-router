import { randomUUID } from "node:crypto";
import { afterAll, afterEach, expect, test, vi } from "vitest";
import { prisma } from "../src/lib/prisma";
import { lockPendingOffers } from "../src/services/locks";
import { markDelivered } from "../src/services/views.service";
import { createScenario } from "./helpers/claim-fixtures";

const scenario = createScenario();

afterEach(() => scenario.cleanup());
afterAll(() => prisma.$disconnect());

const blockedQueries = async () => {
  const [row] = await prisma.$queryRaw<{ total: number }[]>`
    SELECT COUNT(*)::int AS total FROM pg_stat_activity
    WHERE datname = current_database() AND wait_event_type = 'Lock'`;
  return row!.total;
};

test("confirmar la entrega respeta el orden de bloqueo de las ofertas", async () => {
  const [ana] = await scenario.createAgents(1);
  const first = await scenario.createRingingCall([]);
  const second = await scenario.createRingingCall([]);
  const lowId = `a-${randomUUID()}`;
  const highId = `z-${randomUUID()}`;
  for (const [id, callId] of [[highId, first.id], [lowId, second.id]] as const) {
    await prisma.callOffer.create({ data: { id, callId, agentId: ana!.id, round: 1 } });
  }

  let confirmation: Promise<unknown> | undefined;
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "CallOffer" WHERE "id" = ${lowId} FOR UPDATE`;
    confirmation = markDelivered(ana!.id, [highId, lowId]).catch((error) => error);
    await vi.waitFor(async () => expect(await blockedQueries()).toBe(1));
    await lockPendingOffers(tx, first.id, ana!.id);
  });

  expect(await confirmation).toBeUndefined();
  expect(
    await prisma.callOffer.count({ where: { agentId: ana!.id, deliveredAt: { not: null } } }),
  ).toBe(2);
});
