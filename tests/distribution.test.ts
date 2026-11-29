import { randomUUID } from "node:crypto";
import { afterAll, afterEach, expect, test } from "vitest";
import { prisma } from "../src/lib/prisma";
import type { CallProgressEvent } from "../src/providers/telephony";
import { applyCallProgress } from "../src/services/call-progress.service";
import { claimCall } from "../src/services/claim-call.service";
import {
  dispatchQueue,
  expireCall,
  offerCall,
  rejectOffer,
  settleCall,
} from "../src/services/distribution.service";
import { createScenario } from "./helpers/claim-fixtures";

const scenario = createScenario();

afterEach(() => scenario.cleanup());
afterAll(() => prisma.$disconnect());

async function setup(agentCount: number) {
  const campaign = randomUUID();
  const agents = await scenario.createAgents(agentCount, {
    campaigns: [campaign],
    products: ["auto"],
  });
  const { id } = await scenario.createRingingCall([], {
    campaign,
    product: "auto",
    status: "RECEIVED",
    ringExpiresAt: null,
  });
  return { agents, callId: id };
}

const findCall = (id: string) => prisma.call.findUniqueOrThrow({ where: { id } });
const findOffers = (callId: string) =>
  prisma.callOffer.findMany({ where: { callId }, orderBy: { round: "asc" } });
const findAgent = (id: string) => prisma.agent.findUniqueOrThrow({ where: { id } });
const goOffline = (id: string) => prisma.agent.update({ where: { id }, data: { isOnline: false } });

async function accept(callId: string, agentId: string) {
  const offer = await prisma.callOffer.findFirstOrThrow({
    where: { callId, agentId, status: "PENDING" },
  });
  return claimCall({ offerId: offer.id, agentId });
}

async function progress(callId: string, type: "call.connected" | "call.ended" | "failed") {
  const { provider, providerCallId } = await findCall(callId);
  const base = { provider, providerCallId, eventId: randomUUID(), occurredAt: new Date() };
  const event: CallProgressEvent =
    type === "failed"
      ? { ...base, type: "call.failed", reason: "connection_failed" }
      : { ...base, type };
  return { event, ...(await applyCallProgress(event)) };
}

test("ofrece la llamada a todos los elegibles", async () => {
  const { callId, agents } = await setup(3);

  await offerCall(callId);

  expect((await findCall(callId)).status).toBe("RINGING");
  expect((await findOffers(callId)).map((o) => o.agentId).sort()).toEqual(
    agents.map((a) => a.id).sort(),
  );
});

test("sin agentes elegibles la llamada queda en cola y al vencer queda sin respuesta", async () => {
  const { callId } = await setup(0);

  await offerCall(callId);
  expect((await findCall(callId)).status).toBe("QUEUED");

  await prisma.call.update({ where: { id: callId }, data: { deadlineAt: new Date() } });
  await expireCall(callId);
  expect((await findCall(callId)).status).toBe("NO_ANSWER");
});

test("una llamada que nunca se distribuyó también vence", async () => {
  const { callId } = await setup(0);
  await prisma.call.update({ where: { id: callId }, data: { deadlineAt: new Date() } });

  await expireCall(callId);

  expect((await findCall(callId)).status).toBe("NO_ANSWER");
});

test("sin agentes libres, una llamada recién guardada pasa a la cola", async () => {
  const { callId } = await setup(0);

  await dispatchQueue();

  expect((await findCall(callId)).status).toBe("QUEUED");
});

test("al vencer el timbre expiran las ofertas", async () => {
  const { callId } = await setup(2);
  await offerCall(callId);
  await prisma.call.update({ where: { id: callId }, data: { ringExpiresAt: new Date() } });

  await expireCall(callId);

  expect((await findCall(callId)).status).toBe("NO_ANSWER");
  expect((await findOffers(callId)).map((o) => o.status)).toEqual(["EXPIRED", "EXPIRED"]);
});

test("si todos rechazan vuelve a la cola sin prioridad y no se les ofrece de nuevo", async () => {
  const { callId, agents } = await setup(1);
  await offerCall(callId);
  const [offer] = await findOffers(callId);

  await rejectOffer(offer!.id, agents[0]!.id);
  await offerCall(callId);

  expect(await findCall(callId)).toMatchObject({ status: "QUEUED", isPriority: false });
  expect(await findOffers(callId)).toHaveLength(1);
});

test("si queda alguien en línea, el desconectado conserva su oferta", async () => {
  const { callId, agents } = await setup(2);
  await offerCall(callId);
  await goOffline(agents[0]!.id);

  await settleCall(callId);

  expect((await findCall(callId)).status).toBe("RINGING");
  expect((await findOffers(callId)).map((o) => o.status)).toEqual(["PENDING", "PENDING"]);
});

test("si se desconectan todos, vuelve a la cola con prioridad", async () => {
  const { callId, agents } = await setup(1);
  await offerCall(callId);
  await goOffline(agents[0]!.id);

  await settleCall(callId);

  expect(await findCall(callId)).toMatchObject({ status: "QUEUED", isPriority: true });
});

test("recorre asignación, conexión y fin, sin procesar duplicados", async () => {
  const { callId, agents } = await setup(1);
  const agentId = agents[0]!.id;
  await offerCall(callId);
  await accept(callId, agentId);

  const connected = await progress(callId, "call.connected");
  expect((await findCall(callId)).status).toBe("IN_PROGRESS");
  expect((await findAgent(agentId)).workState).toBe("ON_CALL");
  expect((await applyCallProgress(connected.event)).result).toBe("duplicate");

  await progress(callId, "call.ended");
  expect((await findCall(callId)).status).toBe("COMPLETED");
  expect((await findAgent(agentId)).workState).toBe("WRAP_UP");
  expect((await progress(callId, "call.connected")).result).toBe("ignored");
});

test("si el prospecto cuelga mientras timbra, queda abandonada", async () => {
  const { callId } = await setup(2);
  await offerCall(callId);

  await progress(callId, "call.ended");

  expect((await findCall(callId)).status).toBe("ABANDONED");
  expect((await findOffers(callId)).map((o) => o.status)).toEqual(["CANCELLED", "CANCELLED"]);
});

test("una falla de conexión reencola con prioridad sin volver a ofrecer al mismo agente", async () => {
  const { callId, agents } = await setup(1);
  await offerCall(callId);
  await accept(callId, agents[0]!.id);

  await progress(callId, "failed");
  await offerCall(callId);

  expect(await findCall(callId)).toMatchObject({
    status: "QUEUED",
    isPriority: true,
    winnerAgentId: null,
  });
  expect((await findAgent(agents[0]!.id)).workState).toBe("IDLE");
  expect(await findOffers(callId)).toHaveLength(1);
});
