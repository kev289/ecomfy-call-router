import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { connectAgent, type AgentLog } from "./load/agent";
import { describeEnvironment, isUp, sleep, startServer } from "./load/environment";
import { readDatabase } from "./load/report";
import { summarize, tally } from "./load/stats";
import { SIMULATOR } from "../src/providers/telephony";

const setting = (name: string, fallback: number) => Number(process.env[name] ?? fallback);

const config = {
  calls: setting("CALLS", 500),
  agents: setting("AGENTS", 50),
  reactionMs: setting("REACTION_MS", 300),
  readyMs: setting("READY_MS", 500),
  connectMs: setting("SIM_CONNECT_MS", 500),
  talkMs: setting("SIM_CALL_MS", 2000),
  duplicateEvery: 10,
  timeoutMs: 180_000,
};
const port = setting("LOAD_PORT", 3100);
const base = `http://localhost:${port}`;

const database = new URL(process.env.DATABASE_URL!);
database.pathname = "/ecomfy_load";
process.env.DATABASE_URL = database.toString();
execSync("prisma migrate deploy", { stdio: "ignore" });

const { prisma } = await import("../src/lib/prisma");
await prisma.$executeRawUnsafe('TRUNCATE "Agent", "Call", "ProviderEvent" CASCADE');

const environment = {
  ...describeEnvironment(),
  otherAppOnPort3000: await isUp("http://localhost:3000"),
};

const { server, errors } = await startServer(
  {
    ...process.env,
    NODE_ENV: "production",
    PORT: String(port),
    SIM_CONNECT_MS: String(config.connectMs),
    SIM_CALL_MS: String(config.talkMs),
  },
  base,
);

try {
  const log: AgentLog = { firstSeen: new Map(), acceptMs: [], outcomes: [], messages: 0, bytes: 0 };
  const campaign = "load";

  const ids = await Promise.all(
    Array.from({ length: config.agents }, async (_, i) => {
      const response = await fetch(`${base}/api/agents`, {
        method: "POST",
        body: JSON.stringify({ name: `Load ${i + 1}`, campaigns: [campaign], products: ["auto"] }),
      });
      return ((await response.json()) as { id: string }).id;
    }),
  );
  const agents = ids.map((agentId) => connectAgent(log, { base, agentId, ...config }));
  while (!agents.every((agent) => agent.isOnline())) await sleep(100);

  let peakConnections = 0;
  const sampler = setInterval(async () => {
    const [row] = await prisma.$queryRaw<{ total: number }[]>`
      SELECT COUNT(*)::int AS total FROM pg_stat_activity
      WHERE datname = 'ecomfy_load' AND pid <> pg_backend_pid()`;
    peakConnections = Math.max(peakConnections, row!.total);
  }, 500);

  const sentAt = new Map<string, number>();
  const webhookMs: number[] = [];
  const webhookResults: string[] = [];
  const startedAt = performance.now();

  async function sendWebhook(key: string) {
    const requestStart = performance.now();
    if (!sentAt.has(key)) sentAt.set(key, Date.now());
    try {
      const response = await fetch(`${base}/api/webhooks/telephony`, {
        method: "POST",
        body: JSON.stringify({
          provider: SIMULATOR,
          type: "call.incoming",
          eventId: key,
          providerCallId: key,
          occurredAt: new Date(sentAt.get(key)!).toISOString(),
          from: "+15550000000",
          campaign,
          product: "auto",
        }),
      });
      const body = (await response.json()) as { result?: string };
      webhookResults.push(body.result ?? `http_${response.status}`);
    } catch {
      webhookResults.push("network_error");
    }
    webhookMs.push(performance.now() - requestStart);
  }

  console.log(`Enviando ${config.calls} llamadas a ${config.agents} agentes…`);
  await Promise.all(
    Array.from({ length: config.calls }, (_, i) => {
      const key = `call-${i}`;
      return i % config.duplicateEvery === 0
        ? Promise.all([sendWebhook(key), sendWebhook(key)])
        : sendWebhook(key);
    }),
  );
  const burstMs = Math.round(performance.now() - startedAt);

  let pending = config.calls;
  while (pending > 0 && performance.now() - startedAt < config.timeoutMs) {
    await sleep(1000);
    pending = await prisma.call.count({
      where: { status: { notIn: ["COMPLETED", "NO_ANSWER", "ABANDONED"] } },
    });
  }
  const totalMs = Math.round(performance.now() - startedAt);
  clearInterval(sampler);
  agents.forEach((agent) => agent.close());

  const errorLines = errors.join("").split("\n");
  const results = {
    measuredAt: new Date().toISOString(),
    label: process.env.LABEL ?? "sin-etiqueta",
    condition: "build de producción (next build + server.ts con NODE_ENV=production)",
    notes: "Cliente de carga, servidor y PostgreSQL en la misma máquina",
    config,
    environment,
    durationMs: { webhookBurst: burstMs, untilAllClosed: totalMs, unfinishedCalls: pending },
    webhooks: {
      sent: webhookResults.length,
      results: tally(webhookResults),
      responseMs: summarize(webhookMs),
    },
    accepts: { outcomes: tally(log.outcomes), responseMs: summarize(log.acceptMs) },
    clientDeliveryMs: summarize(
      [...log.firstSeen].map(([key, seen]) => seen - sentAt.get(key)!),
    ),
    realtime: { messages: log.messages, megabytes: Math.round(log.bytes / 1e6) },
    peakDatabaseConnections: peakConnections,
    serverErrors: {
      codes: tally(errors.join("").match(/\bP\d{4}\b|\b40P01\b/g) ?? []),
      sample: errorLines.filter((line) => /error/i.test(line)).slice(0, 8),
    },
    ...(await readDatabase(prisma)),
  };

  mkdirSync("load-results", { recursive: true });
  const file = `load-results/${config.calls}x${config.agents}-${results.label}-${results.measuredAt.replaceAll(":", "-").slice(0, 19)}.json`;
  writeFileSync(file, JSON.stringify(results, null, 2) + "\n");
  console.log(JSON.stringify(results, null, 2));
  console.log(`Resultados guardados en ${file}`);
} finally {
  server.kill();
  await prisma.$disconnect();
}
process.exit(0);
