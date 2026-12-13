import { db } from "@/lib/db";
export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const p = db
    .prepare(
      "SELECT f.content,f.mime FROM photos f JOIN props p ON p.id=f.pid WHERE p.published=1 AND p.id=?",
    )
    .get(id);
  if (!p) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(p.content as Uint8Array), {
    headers: {
      "Content-Type": String(p.mime),
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
