import { expect, expectTypeOf, test } from "vitest";
import { agentStatus } from "@/domain/agent-status";
import { CALL_TRANSITIONS, canTransition, isTerminal } from "@/domain/call-state";
import type { AgentWorkState } from "@/types/agent";
import type { CallStatus } from "@/types/call";
import { missedOutcome } from "@/domain/missed-offer";
import { extendedDeadline, ringExpiry } from "@/domain/timing";
import * as db from "@/lib/generated/enums";

const at = (seconds: number) => new Date(seconds * 1000);

test("los estados del dominio coinciden con los de la base", () => {
  expect(Object.keys(CALL_TRANSITIONS).sort()).toEqual(Object.values(db.CallStatus).sort());
  expectTypeOf<CallStatus>().toEqualTypeOf<db.CallStatus>();
  expectTypeOf<AgentWorkState>().toEqualTypeOf<db.AgentWorkState>();
});

test("solo permite las transiciones definidas", () => {
  expect(canTransition("RINGING", "ASSIGNED")).toBe(true);
  expect(canTransition("IN_PROGRESS", "ABANDONED")).toBe(false);
  expect(canTransition("COMPLETED", "RINGING")).toBe(false);
});

test("los estados terminales son tres", () => {
  const terminal = (Object.keys(CALL_TRANSITIONS) as CallStatus[]).filter(isTerminal);
  expect(terminal).toEqual(["COMPLETED", "NO_ANSWER", "ABANDONED"]);
});

test("el timbre nunca supera la fecha límite", () => {
  expect(ringExpiry(at(0), at(45))).toEqual(at(20));
  expect(ringExpiry(at(35), at(45))).toEqual(at(45));
});

test("la extensión solo alarga cuando queda poco tiempo", () => {
  expect(extendedDeadline(at(45), at(10))).toEqual(at(45));
  expect(extendedDeadline(at(45), at(40))).toEqual(at(60));
});

test("el estado visible combina conexión y trabajo", () => {
  expect(agentStatus(false, "IDLE")).toBe("disconnected");
  expect(agentStatus(true, "IDLE")).toBe("available");
  expect(agentStatus(true, "WRAP_UP")).toBe("busy");
});

test.each([
  ["RINGING", null, true, "ringing"],
  ["RINGING", null, false, "requeued"],
  ["QUEUED", null, false, "requeued"],
  ["ASSIGNED", "luis", false, "taken"],
  ["COMPLETED", "luis", false, "taken"],
  ["ASSIGNED", "ana", false, "yours"],
  ["ABANDONED", "ana", false, "abandoned"],
  ["NO_ANSWER", null, false, "no_answer"],
] as const)("al reconectar, una llamada %s con ganador %s y oferta pendiente %s se informa como %s", (status, winnerAgentId, pending, outcome) => {
  expect(missedOutcome({ status, winnerAgentId }, pending, "ana")).toBe(outcome);
});
