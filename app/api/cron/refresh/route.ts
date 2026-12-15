import { timingSafeEqual } from "node:crypto";
import { initDb, jakartaNow, refresh } from "@/lib/db";

function isAuthorizedCron(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return process.env.VERCEL !== "1" && process.env.NODE_ENV !== "production";
  }
  const auth = req.headers.get("authorization") || "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(auth);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  if (!isAuthorizedCron(req)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  await initDb();
  await refresh();
  return Response.json({ ok: true, refreshedAt: jakartaNow() });
}
