import { errorResponse, readJson } from "../../../../lib/http";
import { parseTelephonyEvent } from "../../../../providers/telephony";
import { handleTelephonyEvent } from "../../../../services/call-router.service";

export async function POST(request: Request) {
  try {
    const result = await handleTelephonyEvent(parseTelephonyEvent(await readJson(request)));
    const status = result.result === "unknown_call" ? 409 : 200;
    return Response.json(result, { status });
  } catch (error) {
    return errorResponse(error);
  }
}
