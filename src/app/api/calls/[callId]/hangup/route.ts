import { errorResponse, readJson } from "../../../../../lib/http";
import { hangupCall } from "../../../../../services/call-router.service";

type Context = { params: Promise<{ callId: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const { callId } = await params;
    const { agentId } = await readJson(request);
    const accepted = await hangupCall(callId, typeof agentId === "string" ? agentId : undefined);
    return Response.json({ accepted }, { status: accepted ? 202 : 409 });
  } catch (error) {
    return errorResponse(error);
  }
}
