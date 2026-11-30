import { randomUUID } from "node:crypto";
import type { CallProgressEvent, FailureReason, TelephonyProvider } from "@/types/telephony";
import { SIMULATOR } from "./telephony";

type Options = { connectMs: number; autoEndMs?: number };

type Emit = (event: CallProgressEvent) => Promise<unknown>;

export class SimulatedProvider implements TelephonyProvider {
  private connecting = new Map<string, NodeJS.Timeout>();
  private connected = new Map<string, NodeJS.Timeout | undefined>();

  constructor(
    private emit: Emit,
    private options: Options,
  ) {}

  connect(providerCallId: string) {
    if (this.connecting.has(providerCallId) || this.connected.has(providerCallId)) return;

    const timer = setTimeout(() => {
      this.connecting.delete(providerCallId);
      this.markConnected(providerCallId);
      this.send({ ...this.base(providerCallId), type: "call.connected" });
    }, this.options.connectMs);

    this.connecting.set(providerCallId, timer);
  }

  hangup(providerCallId: string) {
    this.clear(providerCallId);
    this.send({ ...this.base(providerCallId), type: "call.ended" });
  }

  cancel(providerCallId: string, reason: FailureReason) {
    if (this.connected.has(providerCallId)) return;
    this.clear(providerCallId);
    this.send({ ...this.base(providerCallId), type: "call.failed", reason });
  }

  resume(providerCallId: string, connected: boolean) {
    if (!connected) return this.connect(providerCallId);
    if (!this.connected.has(providerCallId)) this.markConnected(providerCallId);
  }

  private markConnected(providerCallId: string) {
    const { autoEndMs } = this.options;
    const autoEnd = autoEndMs ? setTimeout(() => this.hangup(providerCallId), autoEndMs) : undefined;
    this.connected.set(providerCallId, autoEnd);
  }

  private clear(providerCallId: string) {
    clearTimeout(this.connecting.get(providerCallId));
    clearTimeout(this.connected.get(providerCallId));
    this.connecting.delete(providerCallId);
    this.connected.delete(providerCallId);
  }

  private base(providerCallId: string) {
    return { provider: SIMULATOR, eventId: randomUUID(), providerCallId, occurredAt: new Date() };
  }

  private send(event: CallProgressEvent) {
    this.emit(event).catch((error) => console.error("Evento no procesado", event.type, error));
  }
}
