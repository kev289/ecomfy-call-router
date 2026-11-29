import { expect, test } from "vitest";
import { coalesce } from "../src/lib/coalesce";

function controlled() {
  const releases: (() => void)[] = [];
  let runs = 0;
  let active = 0;
  let maxActive = 0;
  const request = coalesce(async () => {
    runs++;
    maxActive = Math.max(maxActive, ++active);
    await new Promise<void>((resolve) => releases.push(resolve));
    active--;
  });
  const release = () => releases.shift()?.();
  return { request, release, runs: () => runs, maxActive: () => maxActive };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test("los avisos durante una ejecución producen exactamente una pasada más", async () => {
  const task = controlled();
  const done = task.request();
  task.request();
  task.request();
  task.request();

  task.release();
  await tick();
  task.release();
  await done;

  expect(task.runs()).toBe(2);
  expect(task.maxActive()).toBe(1);
});

test.each([0, 1, 2, 3, 4, 5, 6])(
  "no pierde un aviso que llega al terminar (%i microtareas después)",
  async (depth) => {
    const task = controlled();
    task.request();

    task.release();
    for (let i = 0; i < depth; i++) await null;
    task.request();
    await tick();

    expect(task.runs()).toBe(2);
    task.release();
  },
);

test("un error no deja el distribuidor bloqueado", async () => {
  let runs = 0;
  const request = coalesce(async () => {
    if (++runs === 1) throw new Error("fallo");
  });

  await request();
  await request();

  expect(runs).toBe(2);
});
