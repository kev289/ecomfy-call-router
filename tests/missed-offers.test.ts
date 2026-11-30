import { afterAll, afterEach, expect, test, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { SIMULATOR } from "@/providers/telephony";
import { bus } from "@/realtime/bus";
import type { Notice } from "@/types/realtime";
import {
  connectAgent,
  disconnectAgent,
  recoverAfterRestart,
} from "@/services/call-router.service";
import { claimCall } from "@/services/claim-call.service";
import { createScenario } from "./helpers/claim-fixtures";

const scenario = createScenario();
const notices: [string, Notice][] = [];
const record = (agentId: string, notice: Notice) => notices.push([agentId, notice]);
bus.on("notice", record);

afterEach(async () => {
  notices.length = 0;
  await scenario.cleanup();
});
afterAll(() => {
  bus.off("notice", record);
  return prisma.$disconnect();
});

const missedFor = (agentId: string) =>
  notices.flatMap(([id, notice]) =>
    id === agentId && notice.type === "missed_offers"
      ? [notice.offers.map((o) => o.outcome)]
      : [],
  );

test("si otro toma la llamada mientras está desconectado, se le informa una sola vez", async () => {
  const [ana, luis] = await scenario.createAgents(2);
  const call = await scenario.createRingingCall([ana!, luis!]);

  await disconnectAgent(ana!.id);
  await claimCall(call.offerFor(luis!));
  await connectAgent(ana!.id);
  await connectAgent(ana!.id);

  expect(missedFor(ana!.id)).toEqual([["taken"]]);
});

test("si reconecta durante el timbre, se le informa que sigue sonando", async () => {
  const [ana, luis] = await scenario.createAgents(2);
  await scenario.createRingingCall([ana!, luis!]);

  await disconnectAgent(ana!.id);
  await connectAgent(ana!.id);

  expect(missedFor(ana!.id)).toEqual([["ringing"]]);
});

test("si era el único con la oferta, se le informa que volvió a la cola", async () => {
  const [ana] = await scenario.createAgents(1);
  await scenario.createRingingCall([ana!]);

  await disconnectAgent(ana!.id);
  await connectAgent(ana!.id);

  expect(missedFor(ana!.id)).toEqual([["requeued"]]);
});

test("si se desconecta con la llamada aceptada, se le informa que volvió a la cola", async () => {
  const [ana] = await scenario.createAgents(1);
  const call = await scenario.createRingingCall([ana!], { provider: SIMULATOR });
  await claimCall(call.offerFor(ana!));

  await disconnectAgent(ana!.id);
  await vi.waitFor(async () => {
    const { status } = await prisma.call.findUniqueOrThrow({ where: { id: call.id } });
    expect(status).toBe("QUEUED");
  });
  await connectAgent(ana!.id);

  expect(missedFor(ana!.id)).toEqual([["requeued"]]);
});

test("un reinicio cuenta como desconexión para todas las ofertas pendientes", async () => {
  const [ana, luis] = await scenario.createAgents(2);
  await scenario.createRingingCall([ana!, luis!]);

  await recoverAfterRestart();
  await connectAgent(ana!.id);
  await connectAgent(luis!.id);

  expect(missedFor(ana!.id)).toEqual([["ringing"]]);
  expect(missedFor(luis!.id)).toEqual([["ringing"]]);
});
