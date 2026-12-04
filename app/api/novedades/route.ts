import { currentUser } from "@/lib/auth";
import { newsStats } from "@/lib/catalog";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sesión requerida" }, { status: 401, headers });
  const value = new URL(request.url).searchParams.get("desde");
  const since = value ? new Date(value) : undefined;
  return Response.json(await newsStats(user, since && !isNaN(+since) ? since : undefined), { headers });
}
