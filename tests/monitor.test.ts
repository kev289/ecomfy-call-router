import { randomUUID } from "node:crypto";
import { afterAll, afterEach, expect, test } from "vitest";
import { prisma } from "../src/lib/prisma";
import { applyCallProgress } from "../src/services/call-progress.service";
import { claimCall } from "../src/services/claim-call.service";
import { offerCall } from "../src/services/distribution.service";
import { monitorView } from "../src/services/views.service";
import { createScenario } from "./helpers/claim-fixtures";

const scenario = createScenario();

afterEach(() => scenario.cleanup());
afterAll(() => prisma.$disconnect());

const indicators = async () => (await monitorView()).indicators;

async function ringingCall() {
  const campaign = randomUUID();
  const [agent] = await scenario.createAgents(1, { campaigns: [campaign], products: ["auto"] });
  const call = await scenario.createRingingCall([agent!], { campaign, product: "auto" });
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
