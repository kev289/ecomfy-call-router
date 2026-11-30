import { randomUUID } from "node:crypto";
import { afterAll, afterEach, expect, test } from "vitest";
import { prisma } from "../src/lib/prisma";
import { pauseAgent } from "../src/services/call-router.service";
import { claimCall } from "../src/services/claim-call.service";
import { offerCall } from "../src/services/distribution.service";
import { createScenario } from "./helpers/claim-fixtures";

const scenario = createScenario();

afterEach(() => scenario.cleanup());
afterAll(() => prisma.$disconnect());

const findAgent = (id: string) => prisma.agent.findUniqueOrThrow({ where: { id } });
const findCall = (id: string) =>
  prisma.call.findUniqueOrThrow({ where: { id }, include: { offers: true } });

test("un agente en pausa no recibe llamadas y al volver queda disponible", async () => {
  const campaign = randomUUID();
  const [ana] = await scenario.createAgents(1, { campaigns: [campaign], products: ["auto"] });
  const call = await scenario.createRingingCall([], {
    campaign,
    product: "auto",
    status: "RECEIVED",
    ringExpiresAt: null,
  });

  expect(await pauseAgent(ana!.id, true)).toBe(true);
  await offerCall(call.id);
  expect(await findCall(call.id)).toMatchObject({ status: "QUEUED", offers: [] });

  expect(await pauseAgent(ana!.id, false)).toBe(true);
  expect((await findAgent(ana!.id)).workState).toBe("IDLE");
});

test("al pausar, sus ofertas vencen, no puede ganar y la llamada vuelve a la cola sin prioridad", async () => {
  const [ana] = await scenario.createAgents(1);
  const call = await scenario.createRingingCall([ana!]);

  await pauseAgent(ana!.id, true);

  expect(await claimCall(call.offerFor(ana!))).toEqual({ outcome: "offer_not_available" });
  expect(await findCall(call.id)).toMatchObject({
    status: "QUEUED",
    isPriority: false,
    offers: [{ status: "EXPIRED", reason: "agent_paused" }],
  });
});

test("un agente en pausa con una oferta pendiente no puede ganarla", async () => {
  const [ana] = await scenario.createAgents(1, { workState: "PAUSED" });
  const call = await scenario.createRingingCall([ana!]);

  expect(await claimCall(call.offerFor(ana!))).toEqual({ outcome: "agent_not_available" });
});

test.each(["CONNECTING", "ON_CALL", "WRAP_UP"] as const)(
  "no se puede usar para liberar ni pausar a un agente en %s",
  async (workState) => {
    const [ana] = await scenario.createAgents(1, { workState });

    expect(await pauseAgent(ana!.id, false)).toBe(false);
    expect(await pauseAgent(ana!.id, true)).toBe(false);
    expect((await findAgent(ana!.id)).workState).toBe(workState);
  },
);
