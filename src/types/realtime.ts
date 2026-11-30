import type { MissedOffer } from "./views";

export type Notice =
  | { type: "offer_taken"; callId: string }
  | { type: "missed_offers"; offers: MissedOffer[] };
