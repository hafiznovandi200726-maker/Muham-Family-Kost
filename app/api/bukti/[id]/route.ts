import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { initDb, manages, one, proofsDir, user } from "@/lib/db";

type ProofRow = {
  customer_id: number;
  owner_id: number;
  file_path: string | null;
  mime: string;
  url: string | null;
  content: Uint8Array | ArrayBuffer | null;
};

export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await initDb();
    const { id } = await params;
    const u = await user();

    const b = await one<ProofRow>(
      `SELECT b.customer_id, p.owner_id, pp.file_path, pp.mime, pp.url, pp.content
       FROM bookings b
       JOIN rooms r ON r.id = b.room_id
       JOIN properties p ON p.id = r.property_id
       LEFT JOIN payment_proofs pp ON pp.id = (
         SELECT id FROM payment_proofs WHERE booking_id = b.id ORDER BY id DESC LIMIT 1
       )
       WHERE b.booking_code = ?
       LIMIT 1`,
      id,
    );

    if (
      !u ||
      !b ||
      (!manages(u, { owner_id: Number(b.owner_id) }) &&
        Number(u.id) !== Number(b.customer_id))
    ) {
      return new Response(null, { status: 404 });
    }

    const headers = {
      "Content-Type": String(b.mime || "application/octet-stream"),
      "Content-Disposition": "attachment",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    };

    if (b.url) {
      const upstream = await fetch(String(b.url), { cache: "no-store" });
      if (!upstream.ok) return new Response(null, { status: 404 });
      const bytes = await upstream.arrayBuffer();
      return new Response(bytes, { headers });
    }

    if (b.content) {
      const bytes =
        b.content instanceof Uint8Array ? b.content : new Uint8Array(b.content);
      if (bytes.byteLength > 0) {
        return new Response(new Uint8Array(bytes), { headers });
      }
    }

    if (b.file_path) {
      const root = path.resolve(proofsDir());
      const fullPath = path.resolve(root, String(b.file_path));
      if (fullPath.startsWith(root + path.sep) && existsSync(fullPath)) {
        const bytes = readFileSync(fullPath);
        return new Response(new Uint8Array(bytes), { headers });
      }
    }

    return new Response(null, { status: 404 });
  } catch (error) {
    console.error("Failed to fetch payment proof:", error);
    return new Response(null, { status: 500 });
  }
}
