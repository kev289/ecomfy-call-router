import { checkDatabase } from "../../../services/health";

export const dynamic = "force-dynamic"; // se ejecuta en cada petición

export async function GET() {
  try {
    await checkDatabase();
    return Response.json({ status: "ok" });
  } catch {
    return Response.json({ status: "error" }, { status: 503 });
  }
}
