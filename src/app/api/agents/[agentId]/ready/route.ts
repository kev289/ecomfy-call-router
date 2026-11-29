import { errorResponse } from "../../../../../lib/http";
import { agentReady } from "../../../../../services/call-router.service";

type Context = { params: Promise<{ agentId: string }> };

export async function POST(_: Request, { params }: Context) {
  try {
    const ready = await agentReady((await params).agentId);
    return Response.json({ ready }, { status: ready ? 200 : 409 });
  } catch (error) {
    return errorResponse(error);
  }
}
