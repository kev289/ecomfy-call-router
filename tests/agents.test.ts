import { afterAll, expect, test } from "vitest";
import { prisma } from "../src/lib/prisma";
import { createAgent, listAgents, markReady } from "../src/services/agents.service";

const ids: string[] = [];

afterAll(async () => {
  await prisma.agent.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});

const input = { name: " Ana ", campaigns: ["auto", "auto"], products: ["seguro-auto"] };

test("crea un agente desconectado y sin valores repetidos", async () => {
  const agent = await createAgent(input);
  ids.push(agent.id);

  expect(agent).toMatchObject({ name: "Ana", campaigns: ["auto"], workState: "IDLE" });
  const listed = (await listAgents()).find((a) => a.id === agent.id);
  expect(listed?.status).toBe("disconnected");
});

test.each([
  ["sin nombre", { ...input, name: "" }],
  ["sin campañas", { ...input, campaigns: [] }],
  ["con productos inválidos", { ...input, products: "seguro-auto" }],
])("rechaza un agente %s", (_, data) => {
  expect(() => createAgent(data)).toThrow();
});

test("solo pasa a disponible desde wrap-up", async () => {
  const agent = await createAgent(input);
  ids.push(agent.id);

  expect(await markReady(agent.id)).toBe(false);
  await prisma.agent.update({ where: { id: agent.id }, data: { workState: "WRAP_UP" } });
  expect(await markReady(agent.id)).toBe(true);
});
