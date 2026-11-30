import { errorResponse } from "../../../../../lib/http";
import { pauseAgent } from "../../../../../services/call-router.service";

type Context = { params: Promise<{ agentId: string }> };

export async function POST(_: Request, { params }: Context) {
  try {
    const paused = await pauseAgent((await params).agentId, true);
    return Response.json({ paused }, { status: paused ? 200 : 409 });
  } catch (error) {
    return errorResponse(error);
  }
}
