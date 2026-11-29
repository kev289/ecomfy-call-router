import { afterAll, afterEach, expect, test } from "vitest";
import { prisma } from "../src/lib/prisma";
import { claimCall } from "../src/services/claim-call.service";
import { createScenario } from "./helpers/claim-fixtures";

const scenario = createScenario();

afterEach(() => scenario.cleanup());
afterAll(() => prisma.$disconnect());

const findCall = (id: string) => prisma.call.findUniqueOrThrow({ where: { id } });
const findAgent = (id: string) => prisma.agent.findUniqueOrThrow({ where: { id } });

test("si 10 agentes aceptan a la vez, solo uno gana", async () => {
  for (let round = 0; round < 20; round++) {
    const agents = await scenario.createAgents(10);
    const call = await scenario.createRingingCall(agents);

    const results = await Promise.all(agents.map((a) => claimCall(call.offerFor(a))));

    const outcomes = results.map((r) => r.outcome).sort();
    expect(outcomes).toEqual([...Array(9).fill("already_taken"), "won"]);

    const winner = agents[results.findIndex((r) => r.outcome === "won")]!;
    expect(await findCall(call.id)).toMatchObject({ status: "ASSIGNED", winnerAgentId: winner.id });
    expect(await prisma.callOffer.count({ where: { callId: call.id, status: "ACCEPTED" } })).toBe(1);
    expect(await prisma.callOffer.count({ where: { callId: call.id, status: "CANCELLED" } })).toBe(9);
    expect(await prisma.callEvent.count({ where: { callId: call.id } })).toBe(1);
  }
});

test("un agente no puede ganar dos llamadas a la vez", async () => {
  for (let round = 0; round < 20; round++) {
    const [ana] = await scenario.createAgents(1);
    const a = await scenario.createRingingCall([ana!]);
    const b = await scenario.createRingingCall([ana!]);

    const results = await Promise.all([claimCall(a.offerFor(ana!)), claimCall(b.offerFor(ana!))]);

    expect(results.map((r) => r.outcome).sort()).toEqual(["agent_not_available", "won"]);
    const lost = results[0]!.outcome === "won" ? b : a;
    expect(await findCall(lost.id)).toMatchObject({ status: "RINGING", winnerAgentId: null });
  }
});

test("el doble clic del ganador no duplica la asignación", async () => {
  const [ana] = await scenario.createAgents(1);
  const call = await scenario.createRingingCall([ana!]);
  const claim = () => claimCall(call.offerFor(ana!));

  const results = await Promise.all([claim(), claim()]);

  expect(results.map((r) => r.outcome)).toEqual(["won", "won"]);
  expect(await prisma.callEvent.count({ where: { callId: call.id } })).toBe(1);
});

test("una oferta rechazada no se puede aceptar", async () => {
  const [ana] = await scenario.createAgents(1);
  const call = await scenario.createRingingCall([ana!]);
  const claim = call.offerFor(ana!);
  await prisma.callOffer.update({ where: { id: claim.offerId }, data: { status: "REJECTED" } });

  expect(await claimCall(claim)).toEqual({ outcome: "offer_not_available" });
  expect(await findCall(call.id)).toMatchObject({ status: "RINGING", winnerAgentId: null });
  expect((await findAgent(ana!.id)).workState).toBe("IDLE");
});

test.each([
  ["el timbre venció", { ringExpiresAt: new Date(Date.now() - 1) }],
  ["el prospecto colgó", { status: "ABANDONED" as const }],
  ["quedó sin respuesta", { status: "NO_ANSWER" as const }],
])("no se puede aceptar si %s", async (_, data) => {
  const [ana] = await scenario.createAgents(1);
  const call = await scenario.createRingingCall([ana!], data);

  expect(await claimCall(call.offerFor(ana!))).toEqual({ outcome: "offer_not_available" });
  expect((await findCall(call.id)).winnerAgentId).toBeNull();
});

test.each([
  ["desconectado", { isOnline: false }],
  ["en pausa", { workState: "PAUSED" as const }],
  ["en wrap-up", { workState: "WRAP_UP" as const }],
])("un agente %s no puede ganar", async (_, data) => {
  const [ana] = await scenario.createAgents(1, data);
  const call = await scenario.createRingingCall([ana!]);

  expect(await claimCall(call.offerFor(ana!))).toEqual({ outcome: "agent_not_available" });
  expect(await findCall(call.id)).toMatchObject({ status: "RINGING", winnerAgentId: null });
});

test("no se puede usar una oferta ajena o inexistente", async () => {
  const [ana, luis] = await scenario.createAgents(2);
  const call = await scenario.createRingingCall([ana!]);
  const { offerId } = call.offerFor(ana!);

  const foreign = await claimCall({ offerId, agentId: luis!.id });
  const missing = await claimCall({ offerId: "no-existe", agentId: ana!.id });

  expect(foreign).toEqual({ outcome: "offer_not_found" });
  expect(missing).toEqual({ outcome: "offer_not_found" });
});

test("si algo falla a mitad del reclamo, no cambia nada", async () => {
  const [ana, luis] = await scenario.createAgents(2);
  const call = await scenario.createRingingCall([ana!, luis!]);
  await prisma.$executeRawUnsafe(`
    CREATE OR REPLACE FUNCTION fail_event() RETURNS trigger LANGUAGE plpgsql
    AS $$ BEGIN RAISE EXCEPTION 'fallo forzado'; END $$`);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER fail_event BEFORE INSERT ON "CallEvent"
    FOR EACH ROW EXECUTE FUNCTION fail_event()`);

  try {
    await expect(claimCall(call.offerFor(ana!))).rejects.toThrow("fallo forzado");
  } finally {
    await prisma.$executeRawUnsafe(`DROP TRIGGER fail_event ON "CallEvent"`);
    await prisma.$executeRawUnsafe(`DROP FUNCTION fail_event`);
  }

  expect(await findCall(call.id)).toMatchObject({ status: "RINGING", winnerAgentId: null });
  expect((await findAgent(ana!.id)).workState).toBe("IDLE");
  expect(await prisma.callOffer.count({ where: { callId: call.id, status: "PENDING" } })).toBe(2);
});

test("dos ganadores con ofertas cruzadas no se bloquean entre sí", async () => {
  for (let round = 0; round < 50; round++) {
    const [ana, luis] = await scenario.createAgents(2);
    const a = await scenario.createRingingCall([ana!, luis!]);
    const b = await scenario.createRingingCall([ana!, luis!]);

    const results = await Promise.all([
      claimCall(a.offerFor(ana!)),
      claimCall(b.offerFor(luis!)),
    ]);

    expect(results.map((r) => r.outcome)).toEqual(["won", "won"]);
    const pending = await prisma.callOffer.count({
      where: { callId: { in: [a.id, b.id] }, status: "PENDING" },
    });
    expect(pending).toBe(0);
    const affected = results.flatMap((r) => (r.outcome === "won" ? r.affectedCallIds : []));
    expect(affected).toHaveLength(1);
  }
});
