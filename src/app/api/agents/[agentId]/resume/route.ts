import { errorResponse } from "../../../../../lib/http";
import { pauseAgent } from "../../../../../services/call-router.service";

type Context = { params: Promise<{ agentId: string }> };

export async function POST(_: Request, { params }: Context) {
  try {
    const resumed = await pauseAgent((await params).agentId, false);
    return Response.json({ resumed }, { status: resumed ? 200 : 409 });
  } catch (error) {
    return errorResponse(error);
  }
}
