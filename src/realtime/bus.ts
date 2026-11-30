import { EventEmitter } from "node:events";
import type { Notice } from "@/types/realtime";

const globalForBus = globalThis as unknown as { bus?: EventEmitter };

export const bus = (globalForBus.bus ??= new EventEmitter());

export const publishChange = () => bus.emit("change");

export const notifyAgent = (agentId: string, notice: Notice) => bus.emit("notice", agentId, notice);
