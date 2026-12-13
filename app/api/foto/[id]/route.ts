import { initDb, one } from "@/lib/db";

type PhotoRow = {
  content: Uint8Array | ArrayBuffer | null;
  mime: string;
  url: string | null;
};

export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await initDb();
    const { id } = await params;
    const pid = Number(id);
    if (!Number.isInteger(pid) || pid <= 0) {
      return new Response(null, { status: 404 });
    }

    const p = await one<PhotoRow>(
      `SELECT pp.content, pp.mime, pp.url
       FROM property_photos pp
       JOIN properties pr ON pr.id = pp.property_id
       WHERE pr.is_published = 1 AND pr.id = ?
       LIMIT 1`,
      pid,
    );

    if (!p) return new Response(null, { status: 404 });

    if (p.url) {
      const upstream = await fetch(String(p.url), { cache: "no-store" });
      if (!upstream.ok) return new Response(null, { status: 404 });
      const bytes = await upstream.arrayBuffer();
      return new Response(bytes, {
        headers: {
          "Content-Type": String(
            p.mime || upstream.headers.get("content-type") || "image/jpeg",
          ),
          "Cache-Control": "no-cache",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    if (!p.content) return new Response(null, { status: 404 });
    const bytes =
      p.content instanceof Uint8Array ? p.content : new Uint8Array(p.content);
    if (bytes.byteLength === 0) return new Response(null, { status: 404 });

    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": String(p.mime),
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Failed to fetch property photo:", error);
    return new Response(null, { status: 500 });
  }
}
