import { execSync, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import os from "node:os";

const run = (command: string) => execSync(command, { encoding: "utf8" }).trim();

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const isUp = (base: string) =>
  fetch(`${base}/api/health`)
    .then((response) => response.ok)
    .catch(() => false);

export function describeEnvironment() {
  return {
    commit: run("git rev-parse --short HEAD"),
    uncommittedChanges: run("git status --porcelain") !== "",
    buildId: readFileSync(".next/BUILD_ID", "utf8").trim(),
    node: process.version,
    cpu: os.cpus()[0]?.model,
    threads: os.cpus().length,
    memoryGb: Math.round(os.totalmem() / 1024 ** 3),
    os: `${os.type()} ${os.release()}`,
    loadAverageAtStart: os.loadavg()[0],
  };
}

export async function startServer(env: NodeJS.ProcessEnv, base: string) {
  if (await isUp(base)) throw new Error(`Ya hay un servidor en ${base}`);

  const server = spawn(process.execPath, ["--import", "tsx", "--env-file=.env", "server.ts"], {
    env,
  });
  const errors: string[] = [];
  server.stderr.on("data", (chunk) => errors.push(String(chunk)));
  server.stdout.resume();

  for (let attempt = 0; attempt < 100; attempt++) {
    if (await isUp(base)) return { server, errors };
    await sleep(200);
  }
  server.kill();
  throw new Error(`El servidor no inició:\n${errors.join("")}`);
}
