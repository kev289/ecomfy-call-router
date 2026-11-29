import { afterAll, afterEach, expect, test } from "vitest";
import { prisma } from "../src/lib/prisma";
import { claimCall } from "../src/services/claim-call.service";
import { agentViews } from "../src/services/views.service";
import { createScenario } from "./helpers/claim-fixtures";

const scenario = createScenario();

afterEach(() => scenario.cleanup());
afterAll(() => prisma.$disconnect());

test("la consulta conjunta entrega a cada agente solo lo suyo", async () => {
  const [ana, luis] = await scenario.createAgents(2);
  const forAna = await scenario.createRingingCall([ana!]);
  const forLuis = await scenario.createRingingCall([luis!]);
  const wonByAna = await scenario.createRingingCall([ana!]);

  let views = await agentViews([ana!.id, luis!.id]);
  expect(views.get(ana!.id)!.offers).toHaveLength(2);
  expect(views.get(luis!.id)!.offers.map((o) => o.id)).toEqual([forLuis.offerFor(luis!).offerId]);

  await claimCall(wonByAna.offerFor(ana!));
  views = await agentViews([ana!.id, luis!.id]);

  expect(views.get(ana!.id)!.currentCall?.id).toBe(wonByAna.id);
  expect(views.get(ana!.id)!.offers.map((o) => o.id)).not.toContain(forAna.offerFor(ana!).offerId);
  expect(views.get(luis!.id)).toMatchObject({ currentCall: null, offers: [{}] });
});
