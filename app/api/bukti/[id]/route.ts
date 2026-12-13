import { db, user, manages } from "@/lib/db";
export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params,
    u = await user();
  const b = db
    .prepare(
      "SELECT b.uid,b.proof,b.mime,p.owner FROM bookings b JOIN rooms r ON r.id=b.rid JOIN props p ON p.id=r.pid WHERE b.id=?",
    )
    .get(id);
  if (
    !u ||
    !b ||
    (!manages(u, { owner: Number(b.owner) }) && u.id !== b.uid) ||
    !b.proof
  )
    return new Response(null, { status: 404 });
  return new Response(new Uint8Array(b.proof as Uint8Array), {
    headers: {
      "Content-Type": String(b.mime),
      "Content-Disposition": "attachment",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
