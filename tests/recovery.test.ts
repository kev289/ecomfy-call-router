import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, expect, test, vi } from "vitest";
import { prisma } from "../src/lib/prisma";
import { SIMULATOR } from "../src/providers/telephony";
import { createScenario } from "./helpers/claim-fixtures";

const scenario = createScenario();
const providerCallId = randomUUID();
const processes: ChildProcess[] = [];

afterEach(async () => {
  processes.forEach((child) => child.kill("SIGKILL"));
  await prisma.call.deleteMany({ where: { providerCallId } });
  await scenario.cleanup();
});
afterAll(() => prisma.$disconnect());

function serverProcess(args: string[], env: Record<string, string> = {}) {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "tests/helpers/server-process.ts", ...args],
    { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "inherit"] },
  );
  processes.push(child);
  return child;
}

const findCall = () =>
  prisma.call.findUnique({
    where: { provider_providerCallId: { provider: SIMULATOR, providerCallId } },
    include: { offers: true },
  });

test(
  "recupera una llamada guardada cuando el proceso muere antes de distribuirla",
  { timeout: 20_000 },
  async () => {
    const campaign = randomUUID();
    const [agent] = await scenario.createAgents(1, { campaigns: [campaign], products: ["auto"] });

    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Agent" WHERE "id" = ${agent!.id} FOR UPDATE`;

        const server = serverProcess(["receive", providerCallId, campaign]);
        await once(server.stdout!, "data");
        server.kill("SIGKILL");
        await once(server, "exit");
      },
      { timeout: 15_000 },
    );

    expect(await findCall()).toMatchObject({ status: "RECEIVED", offers: [] });

    serverProcess(["recover"]);

    await vi.waitFor(
      async () => {
        const call = await findCall();
        expect(call?.status).toBe("RINGING");
        expect(call?.offers).toMatchObject([{ agentId: agent!.id, status: "PENDING" }]);
      },
      { timeout: 10_000, interval: 100 },
    );
  },
);

async function callWithWinner(status: "ASSIGNED" | "IN_PROGRESS") {
  const [agent] = await scenario.createAgents(1, {
    workState: status === "ASSIGNED" ? "CONNECTING" : "ON_CALL",
  });
  const call = await scenario.createRingingCall([agent!], {
    provider: SIMULATOR,
    status,
    ringExpiresAt: null,
    winner: { connect: { id: agent!.id } },
    assignedAt: new Date(),
    connectedAt: status === "IN_PROGRESS" ? new Date() : null,
  });
  await prisma.callOffer.updateMany({ where: { callId: call.id }, data: { status: "ACCEPTED" } });
  return { agentId: agent!.id, callId: call.id };
}

const state = async (agentId: string, callId: string) => ({
  agent: await prisma.agent.findUniqueOrThrow({ where: { id: agentId } }),
  call: await prisma.call.findUniqueOrThrow({ where: { id: callId }, include: { offers: true } }),
});

test(
  "tras reiniciar, una llamada que conectaba vuelve a la cola con prioridad y el agente queda libre",
  { timeout: 20_000 },
  async () => {
    const { agentId, callId } = await callWithWinner("ASSIGNED");

    serverProcess(["restart"]);

    await vi.waitFor(
      async () => {
        const { agent, call } = await state(agentId, callId);
        expect(call).toMatchObject({ status: "QUEUED", isPriority: true, winnerAgentId: null });
        expect(agent).toMatchObject({ isOnline: false, workState: "IDLE" });
        expect(call.offers[0]!.disconnectedAt).not.toBeNull();
      },
      { timeout: 10_000, interval: 100 },
    );
  },
);

test(
  "tras reiniciar, una llamada en curso sigue hasta su fin y el agente pasa a cierre",
  { timeout: 20_000 },
  async () => {
    const { agentId, callId } = await callWithWinner("IN_PROGRESS");

    serverProcess(["restart"], { SIM_CALL_MS: "300" });

    await vi.waitFor(
      async () => {
        const { agent, call } = await state(agentId, callId);
        expect(call.status).toBe("COMPLETED");
        expect(agent.workState).toBe("WRAP_UP");
      },
      { timeout: 10_000, interval: 100 },
    );
  },
);
