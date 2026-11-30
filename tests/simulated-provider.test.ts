import { expect, test, vi } from "vitest";
import { SimulatedProvider } from "../src/providers/simulated.provider";

const emitted = (emit: ReturnType<typeof vi.fn>) => emit.mock.calls.map(([event]) => event.type);

test("al reanudar una llamada que estaba conectando, termina de conectar", async () => {
  const emit = vi.fn(async () => {});
  const provider = new SimulatedProvider(emit, { connectMs: 1 });

  provider.resume("call-1", false);

  await vi.waitFor(() => expect(emitted(emit)).toEqual(["call.connected"]));
});

test("al reanudar una llamada en curso, no se cancela y termina sola", async () => {
  const emit = vi.fn(async () => {});
  const provider = new SimulatedProvider(emit, { connectMs: 1, autoEndMs: 1 });

  provider.resume("call-1", true);
  provider.cancel("call-1", "agent_disconnected");

  await vi.waitFor(() => expect(emitted(emit)).toEqual(["call.ended"]));
});
