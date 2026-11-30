import { randomUUID } from "node:crypto";
import { afterAll, expect, test } from "vitest";
import { prisma } from "@/lib/prisma";
import { parseTelephonyEvent } from "@/providers/telephony";
import type { IncomingCallEvent } from "@/types/telephony";
import { receiveCall } from "@/services/intake.service";

const provider = `test-${randomUUID()}`;

afterAll(async () => {
  await prisma.call.deleteMany({ where: { provider } });
  await prisma.providerEvent.deleteMany({ where: { provider } });
  await prisma.$disconnect();
});

const incoming = (eventId: string, providerCallId: string): IncomingCallEvent => ({
  provider,
  eventId,
  providerCallId,
  type: "call.incoming",
  occurredAt: new Date(),
  from: "+15550000000",
  campaign: "auto",
  product: "seguro-auto",
});

test("el mismo webhook enviado 10 veces a la vez crea una sola llamada", async () => {
  const event = incoming("evt-1", "call-1");

  const results = await Promise.all(Array.from({ length: 10 }, () => receiveCall(event)));

  expect(results.filter((r) => r.result === "created")).toHaveLength(1);
  expect(new Set(results.map((r) => r.callId)).size).toBe(1);
  expect(await prisma.call.count({ where: { provider, providerCallId: "call-1" } })).toBe(1);
});

test("dos eventos distintos de la misma llamada no la duplican", async () => {
  const results = await Promise.all([
    receiveCall(incoming("evt-2", "call-2")),
    receiveCall(incoming("evt-3", "call-2")),
  ]);

  expect(results.map((r) => r.result).sort()).toEqual(["created", "duplicate"]);
});

test("la fecha límite se fija 45 segundos después de recibirla", async () => {
  const { callId } = await receiveCall(incoming("evt-4", "call-4"));

  const call = await prisma.call.findUniqueOrThrow({ where: { id: callId } });
  expect(call.status).toBe("RECEIVED");
  expect(call.deadlineAt.getTime() - call.receivedAt.getTime()).toBe(45_000);
});

test("rechaza un webhook incompleto", () => {
  expect(() => parseTelephonyEvent({ provider, type: "call.incoming" })).toThrow();
});
