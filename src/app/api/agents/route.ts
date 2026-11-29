import { errorResponse, readJson } from "../../../lib/http";
import { createAgent, listAgents } from "../../../services/agents.service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return Response.json(await listAgents());
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    return Response.json(await createAgent(await readJson(request)), { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
