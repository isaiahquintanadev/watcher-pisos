import { currentUser, sameOrigin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { pushConfig, validPushEndpoint } from "@/lib/push-config";

const base64url = /^[A-Za-z0-9_-]+$/;
const privateHeaders = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403, headers: privateHeaders });
  const user = await currentUser();
  if (!user) return new Response(null, { status: 401, headers: privateHeaders });
  if (!pushConfig()) return new Response(null, { status: 503, headers: privateHeaders });
  const raw = await request.text();
  if (raw.length > 4096) return new Response(null, { status: 413, headers: privateHeaders });
  try {
    const { endpoint, keys, label } = JSON.parse(raw);
    if (!validPushEndpoint(endpoint) || !keys || typeof keys.p256dh !== "string" || typeof keys.auth !== "string" ||
      keys.p256dh.length !== 87 || keys.auth.length !== 22 || !base64url.test(keys.p256dh) || !base64url.test(keys.auth)) {
      return new Response(null, { status: 400, headers: privateHeaders });
    }
    const p256dh = keys.p256dh as string;
    const auth = keys.auth as string;
    const name = typeof label === "string" && label.trim() ? label.trim().slice(0, 60) : "Este navegador";
    const saved = await prisma.$transaction(async (db) => {
      await db.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(621701, 3)`;
      const existing = await db.pushSubscription.findUnique({ where: { endpoint } });
      if (existing && existing.userId !== user.id && (existing.p256dh !== p256dh || existing.auth !== auth)) return false;
      const count = await db.pushSubscription.count({ where: { userId: user.id } });
      if (count >= 10 && existing?.userId !== user.id) return false;
      const data = { userId: user.id, p256dh, auth, label: name };
      await db.pushSubscription.upsert({ where: { endpoint }, create: { endpoint, ...data }, update: data });
      return true;
    });
    return new Response(null, { status: saved ? 204 : 409, headers: privateHeaders });
  } catch (error) {
    return new Response(null, { status: error instanceof SyntaxError ? 400 : 503, headers: privateHeaders });
  }
}
