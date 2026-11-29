import { EventEmitter } from "node:events";

export type Notice = { type: "offer_taken"; callId: string };

const globalForBus = globalThis as unknown as { bus?: EventEmitter };

export const bus = (globalForBus.bus ??= new EventEmitter());

export const publishChange = () => bus.emit("change");

export const notifyAgent = (agentId: string, notice: Notice) => bus.emit("notice", agentId, notice);
