import { errorResponse, readJson } from "../../../../../lib/http";
import { text } from "../../../../../lib/input";
import { acceptOffer, declineOffer } from "../../../../../services/call-router.service";

type Context = { params: Promise<{ offerId: string; action: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const { offerId, action } = await params;
    const agentId = text((await readJson(request)).agentId, "agentId");

    if (action === "accept") {
      const result = await acceptOffer(offerId, agentId);
      return Response.json(result, { status: result.outcome === "won" ? 200 : 409 });
    }
    if (action === "reject") {
      const rejected = await declineOffer(offerId, agentId);
      return Response.json({ rejected }, { status: rejected ? 200 : 409 });
    }
    return Response.json({ error: "Acción no válida" }, { status: 404 });
  } catch (error) {
    return errorResponse(error);
  }
}
