import { randomUUID } from "node:crypto";
import { afterAll, expect, test } from "vitest";
import { POST } from "../src/app/api/webhooks/telephony/route";
import { prisma } from "../src/lib/prisma";

afterAll(() => prisma.$disconnect());

test("rechaza con 400 un proveedor no registrado y no guarda nada", async () => {
  const id = randomUUID();
  const body = {
    provider: "desconocido",
    type: "call.incoming",
    eventId: id,
    providerCallId: id,
    occurredAt: new Date().toISOString(),
    from: "+15550000000",
    campaign: "auto",
    product: "auto",
  };

  const response = await POST(
    new Request("http://localhost/api/webhooks/telephony", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  );

  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "provider no está registrado" });
  expect(await prisma.call.count({ where: { providerCallId: id } })).toBe(0);
  expect(await prisma.providerEvent.count({ where: { providerEventId: id } })).toBe(0);
});
