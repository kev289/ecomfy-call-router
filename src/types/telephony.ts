export type FailureReason = "connection_failed" | "agent_disconnected";

type EventBase = {
  provider: string;
  eventId: string;
  providerCallId: string;
  occurredAt: Date;
};

export type IncomingCallEvent = EventBase & {
  type: "call.incoming";
  from: string;
  campaign: string;
  product: string;
};

export type CallProgressEvent = EventBase &
  (
    | { type: "call.connected" }
    | { type: "call.ended" }
    | { type: "call.failed"; reason: FailureReason }
  );

export type TelephonyEvent = IncomingCallEvent | CallProgressEvent;

export interface TelephonyProvider {
  connect(providerCallId: string): void;
  hangup(providerCallId: string): void;
  cancel(providerCallId: string, reason: FailureReason): void;
  resume(providerCallId: string, connected: boolean): void;
}
