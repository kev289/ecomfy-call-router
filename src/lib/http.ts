import { InvalidInput } from "./input";

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") throw new InvalidInput("JSON inválido");
  return body as Record<string, unknown>;
}

export function errorResponse(error: unknown): Response {
  if (error instanceof InvalidInput) {
    return Response.json({ error: error.message }, { status: 400 });
  }
  console.error(error);
  return Response.json({ error: "Error interno" }, { status: 500 });
}
