import { randomUUID } from "node:crypto";
import { afterAll, afterEach, expect, test } from "vitest";
import { prisma } from "../src/lib/prisma";
import { applyCallProgress } from "../src/services/call-progress.service";
import { claimCall } from "../src/services/claim-call.service";
import { expireCall, offerCall, rejectOffer } from "../src/services/distribution.service";
import { monitorView } from "../src/services/views.service";
import { createScenario } from "./helpers/claim-fixtures";

const scenario = createScenario();

afterEach(() => scenario.cleanup());
afterAll(() => prisma.$disconnect());

const indicators = async () => (await monitorView()).indicators;

async function ringingCall() {
  const campaign = randomUUID();
  const [agent] = await scenario.createAgents(1, { campaigns: [campaign], products: ["auto"] });
  const call = await scenario.createRingingCall([agent!], {
    campaign,
    product: "auto",
    receivedAt: new Date(Date.now() - 5_000),
  });
  return { agent: agent!, call, accept: () => claimCall(call.offerFor(agent!)) };
}

async function send(callId: string, type: "call.ended" | "agent_disconnected") {
  const { provider, providerCallId } = await prisma.call.findUniqueOrThrow({
    where: { id: callId },
  });
  const base = { provider, providerCallId, eventId: randomUUID(), occurredAt: new Date() };
  await applyCallProgress(
    type === "call.ended"
      ? { ...base, type }
      : { ...base, type: "call.failed", reason: type },
  );
}

test("una llamada reasignada cuenta una sola vez", async () => {
  const before = await indicators();
  const { agent, call, accept } = await ringingCall();

  await accept();
  await send(call.id, "agent_disconnected");
  expect((await indicators()).everAssigned).toBe(before.everAssigned + 1);

  await offerCall(call.id);
  const offer = await prisma.callOffer.findFirstOrThrow({
    where: { callId: call.id, status: "PENDING" },
  });
  expect((await claimCall({ offerId: offer.id, agentId: offer.agentId })).outcome).toBe("won");

  expect(offer.agentId).toBe(agent.id);
  expect(
    await prisma.callEvent.count({ where: { callId: call.id, type: "CALL_ASSIGNED" } }),
  ).toBe(2);
  expect((await indicators()).everAssigned).toBe(before.everAssigned + 1);
});

test("una llamada abandonada sin asignar solo suma a abandonadas", async () => {
  const before = await indicators();
  const { call } = await ringingCall();

  await send(call.id, "call.ended");

  const after = await indicators();
  expect(after.abandoned).toBe(before.abandoned + 1);
  expect(after.everAssigned).toBe(before.everAssigned);
});

test("una llamada asignada y luego abandonada suma a ambos", async () => {
  const before = await indicators();
  const { call, accept } = await ringingCall();

  await accept();
  await send(call.id, "call.ended");

  const after = await indicators();
  expect(after.abandoned).toBe(before.abandoned + 1);
  expect(after.everAssigned).toBe(before.everAssigned + 1);
});

const findCall = (id: string) => prisma.call.findUniqueOrThrow({ where: { id } });
const row = async (id: string) => (await monitorView()).calls.find((c) => c.id === id)!;
const expireSearch = (id: string) =>
  prisma.call.update({ where: { id }, data: { deadlineAt: new Date() } });

async function eventTypes(callId: string) {
  const events = await prisma.callEvent.findMany({ where: { callId }, orderBy: { id: "asc" } });
  return events.map((e) => e.type);
}

async function firstAssignment() {
  const context = await ringingCall();
  await context.accept();
  const { assignedAt, receivedAt } = await findCall(context.call.id);
  return {
    ...context,
    ms: assignedAt!.getTime() - receivedAt.getTime(),
    average: (await indicators()).avgFirstAssignmentMs,
  };
}

async function expectFirstAssignmentKept(callId: string, ms: number, average: number | null) {
  expect((await row(callId)).firstAssignmentMs).toBe(ms);
  expect((await indicators()).avgFirstAssignmentMs).toBe(average);
}

test("al reasignar se mantiene el tiempo de la primera asignación", async () => {
  const { call, ms, average } = await firstAssignment();
  await send(call.id, "agent_disconnected");
  await new Promise((resolve) => setTimeout(resolve, 50));
  await offerCall(call.id);
  const offer = await prisma.callOffer.findFirstOrThrow({
    where: { callId: call.id, status: "PENDING" },
  });

  await claimCall({ offerId: offer.id, agentId: offer.agentId });

  const { assignedAt, receivedAt } = await findCall(call.id);
  expect(assignedAt!.getTime() - receivedAt.getTime()).toBeGreaterThan(ms);
  await expectFirstAssignmentKept(call.id, ms, average);
});

test("una llamada que espera en cola tras el fallo sigue en el promedio", async () => {
  const { call, ms, average } = await firstAssignment();

  await send(call.id, "agent_disconnected");

  expect(await findCall(call.id)).toMatchObject({
    status: "QUEUED",
    winnerAgentId: null,
    assignedAt: null,
  });
  await expectFirstAssignmentKept(call.id, ms, average);
});

test("un fallo sin tiempo restante borra la asignación y conserva los eventos", async () => {
  const { call, ms, average } = await firstAssignment();
  await expireSearch(call.id);

  await send(call.id, "agent_disconnected");

  expect(await findCall(call.id)).toMatchObject({
    status: "NO_ANSWER",
    winnerAgentId: null,
    assignedAt: null,
  });
  expect(await eventTypes(call.id)).toEqual(["CALL_ASSIGNED", "CALL_FAILED", "CALL_NO_ANSWER"]);
  await expectFirstAssignmentKept(call.id, ms, average);
});

test("el timbre se conserva en cola y no suma la espera posterior", async () => {
  const { agent, call } = await ringingCall();
  await prisma.callEvent.create({
    data: { callId: call.id, type: "CALL_OFFERED", createdAt: new Date(Date.now() - 3_000) },
  });

  await rejectOffer(call.offerFor(agent).offerId, agent.id);
  const queued = await row(call.id);
  expect(queued.status).toBe("QUEUED");
  expect(queued.ringMs).toBeGreaterThanOrEqual(3_000);

  await new Promise((resolve) => setTimeout(resolve, 50));
  await expireSearch(call.id);
  await expireCall(call.id);

  const closed = await row(call.id);
  expect(closed.status).toBe("NO_ANSWER");
  expect(closed.ringMs).toBe(queued.ringMs);
});

test("cuenta los fallos técnicos después de aceptar", async () => {
  const before = await indicators();
  const { call, accept } = await ringingCall();
  await accept();
  await send(call.id, "agent_disconnected");

  expect((await indicators()).technicalFailures).toBe(before.technicalFailures + 1);
});

test("mide la espera de la llamada más antigua que sigue sin agente", async () => {
  await scenario.createRingingCall([], { receivedAt: new Date(Date.now() - 60_000) });

  expect((await indicators()).oldestWaitingMs).toBeGreaterThanOrEqual(60_000);
});

test("detecta ofertas sin entregar y asignaciones que no conectan", async () => {
  const before = await indicators();
  const [ana, luis] = await scenario.createAgents(2);
  const old = new Date(Date.now() - 15_000);
  await prisma.callOffer.create({
    data: { callId: (await scenario.createRingingCall([])).id, agentId: ana!.id, round: 1, sentAt: old },
  });
  await scenario.createRingingCall([luis!]);
  await scenario.createRingingCall([], {
    status: "ASSIGNED",
    ringExpiresAt: null,
    winner: { connect: { id: luis!.id } },
    assignedAt: old,
  });

  const after = await indicators();
  expect(after.undeliveredOffers).toBe(before.undeliveredOffers + 1);
  expect(after.stalledConnections).toBe(before.stalledConnections + 1);
});

test("el timbre total suma las rondas y no cuenta la espera en cola entre ellas", async () => {
  const { call } = await ringingCall();
  const at = (secondsAgo: number) => new Date(Date.now() - secondsAgo * 1_000);
  await prisma.callEvent.createMany({
    data: (
      [
        ["CALL_OFFERED", 10],
        ["CALL_REQUEUED", 8],
        ["CALL_OFFERED", 5],
        ["CALL_ASSIGNED", 4],
      ] as const
    ).map(([type, secondsAgo]) => ({ callId: call.id, type, createdAt: at(secondsAgo) })),
  });

  expect((await row(call.id)).ringMs).toBe(3_000);
});
