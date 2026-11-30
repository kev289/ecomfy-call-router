import { EventEmitter } from "node:events";
import type { MissedOffer } from "../services/missed-offers.service";

export type Notice =
  | { type: "offer_taken"; callId: string }
  | { type: "missed_offers"; offers: MissedOffer[] };

const globalForBus = globalThis as unknown as { bus?: EventEmitter };

export const bus = (globalForBus.bus ??= new EventEmitter());

export const publishChange = () => bus.emit("change");

export const notifyAgent = (agentId: string, notice: Notice) => bus.emit("notice", agentId, notice);
