import { randomUUID } from "node:crypto";
import { SIMULATOR } from "../../src/providers/telephony";
import { startSweeper } from "../../src/realtime/sweeper";
import { handleTelephonyEvent, recoverAfterRestart } from "../../src/services/call-router.service";

const [mode, providerCallId, campaign] = process.argv.slice(2);

if (mode === "receive") {
  await handleTelephonyEvent({
    provider: SIMULATOR,
    eventId: randomUUID(),
    providerCallId: providerCallId!,
    type: "call.incoming",
    occurredAt: new Date(),
    from: "+15550000000",
    campaign: campaign!,
    product: "auto",
  });
  console.log("saved");
  setInterval(() => {}, 1_000);
} else {
  if (mode === "restart") await recoverAfterRestart();
  startSweeper();
}
