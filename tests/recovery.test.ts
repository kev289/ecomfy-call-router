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

function serverProcess(...args: string[]) {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "tests/helpers/server-process.ts", ...args],
    { env: process.env, stdio: ["ignore", "pipe", "inherit"] },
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

        const server = serverProcess("receive", providerCallId, campaign);
        await once(server.stdout!, "data");
        server.kill("SIGKILL");
        await once(server, "exit");
      },
      { timeout: 15_000 },
    );

    expect(await findCall()).toMatchObject({ status: "RECEIVED", offers: [] });

    serverProcess("recover");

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
