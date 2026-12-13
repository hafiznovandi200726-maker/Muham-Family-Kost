import {
  all,
  available,
  initDb,
  money,
  period,
  price,
  today,
  unitLabel,
} from "@/lib/db";

const kosTopics =
  /\b(kos|kost|kamar|sewa|tarif|harga|biaya|fasilitas|ukuran|luas|booking|pesan|pemesanan|check[ -]?in|check[ -]?out|tinggal|penghuni|alamat|lokasi|kontak|pengelola|parkir|listrik|air|mandi|wifi|internet|tersedia|kosong|durasi|tanggal|pindah|kontrak|deposit|uang muka|pembayaran|bayar|transfer|motor|mobil|kendaraan|tamu|pasangan|hewan|aturan|kebijakan|menginap|jam malam|diskon|promo)(?:nya|ku|mu)?\b/i;

const greetingOnly =
  /^(hai|halo|hello|hei|hi|pagi|siang|sore|malam|terima kasih|makasih|thanks)[.!?\s]*$/i;

const outOfScope =
  "Aku khusus bantu soal kos ini ya 😊 Tanya aku tentang harga, kamar, fasilitas, lokasi, atau ketersediaan.";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const q = typeof body?.q === "string" ? body.q.trim() : "";
  if (!q || q.length > 500)
    return Response.json({ error: "Pesan tidak valid" }, { status: 400 });

  if (greetingOnly.test(q))
    return Response.json({
      answer:
        "Hai! 👋 Senang bisa bantu. Lagi cari info harga, kamar, fasilitas, atau lokasi kos?",
    });

  if (!kosTopics.test(q)) return Response.json({ answer: outOfScope });

  try {
    await initDb();
    const items = await all(
      `SELECT t.id, t.property_id, t.name, t.size_info, t.price, t.billing_unit,
              p.name AS property, p.address, p.contact_whatsapp, p.bank_info, p.facilities
       FROM room_types t
       JOIN properties p ON p.id = t.property_id
       WHERE p.is_published = 1
       ORDER BY t.id`,
    );

    if (!items.length) {
      return Response.json({
        answer:
          "Saat ini katalog kamar sedang diperbarui oleh pengelola. Silakan cek kembali sebentar lagi ya.",
      });
    }

    const dates = q.match(/\d{4}-\d{2}-\d{2}/g);
    const startDate =
      dates && dates.length >= 1 && dates[0] >= today() ? dates[0] : today();
    const endDate =
      dates && dates.length >= 2 && dates[1] > startDate ? dates[1] : null;

    const lower = q.toLowerCase();
    const parts: string[] = [];

    if (
      /\b(tarif|harga|biaya|sewa|diskon|promo|uang muka|deposit)(?:nya|ku|mu)?\b/.test(
        lower,
      )
    ) {
      const lines = await Promise.all(
        items.map(async (t) => {
          const p = await price(
            {
              property_id: Number(t.property_id),
              name: String(t.name),
              price: Number(t.price),
            },
            1,
          );
          const unit = unitLabel(String(t.billing_unit));
          const promoText =
            p.discount > 0
              ? ` (sedang ada promo potongan ${money(p.discount)}, total menjadi ${money(p.total)})`
              : "";
          return `${t.property} — ${t.name} (${t.size_info}): ${money(t.price)} per ${unit}${promoText}`;
        }),
      );
      parts.push("Tarif sewa saat ini: " + lines.join("; ") + ".");
    }

    if (
      /\b(fasilitas|air|cctv|keamanan|kebersihan|perbaikan|ukuran|luas|kamar)(?:nya|ku|mu)?\b/.test(
        lower,
      )
    ) {
      const lines = items.map(
        (t) =>
          `${t.property} (${t.name}, ${t.size_info}): fasilitas termasuk ${t.facilities}`,
      );
      parts.push(lines.join("; ") + ".");
    }

    if (
      /\b(listrik|wifi|internet|parkir|motor|mobil|kendaraan|tamu|pasangan|hewan|aturan|kebijakan|jam malam|mandi)(?:nya|ku|mu)?\b/.test(
        lower,
      )
    ) {
      const contactHint = items
        .map((i) => i.contact_whatsapp)
        .find((c) => Boolean(c));
      parts.push(
        "Ketentuan spesifik tersebut belum tercatat di katalog." +
          (contactHint
            ? ` Silakan konfirmasikan langsung ke pengelola (${contactHint}).`
            : " Silakan konfirmasikan kepada pengelola sebelum memesan."),
      );
    }

    if (
      /\b(lokasi|alamat|kontak|pengelola|transfer|bayar|pembayaran)(?:nya|ku|mu)?\b/.test(
        lower,
      )
    ) {
      const lines = items.map((t) => {
        const contactInfo = [t.contact_whatsapp, t.bank_info]
          .filter(Boolean)
          .join(" · ");
        return `${t.property} — Alamat: ${t.address || "belum tercatat"}, Kontak & instruksi transfer: ${contactInfo || "belum tercatat"}`;
      });
      parts.push(lines.join("; ") + ".");
    }

    if (
      /\b(tersedia|kosong|cek|booking|pesan|pemesanan|durasi|tanggal|check[ -]?in|check[ -]?out)\b/.test(
        lower,
      ) ||
      endDate
    ) {
      const lines = await Promise.all(
        items.map(async (t) => {
          const calcEnd =
            endDate || period(startDate, 1, String(t.billing_unit));
          const avail = await available(
            Number(t.property_id),
            String(t.name),
            startDate,
            calcEnd,
          );
          return `${t.property} (${t.name}): ${avail.length} kamar tersedia untuk periode ${startDate} s/d ${calcEnd}`;
        }),
      );
      parts.push(
        lines.join("; ") +
          ". Kamu bisa memilih tanggal dan kamar langsung di halaman Katalog Kamar.",
      );
    }

    if (!parts.length) {
      const first = items[0];
      const p = await price(
        {
          property_id: Number(first.property_id),
          name: String(first.name),
          price: Number(first.price),
        },
        1,
      );
      const unit = unitLabel(String(first.billing_unit));
      parts.push(
        `${first.property} menawarkan ${first.name} (${first.size_info}) dengan tarif ${money(first.price)} per ${unit}` +
          (p.discount > 0 ? ` (promo ${money(p.total)})` : "") +
          ` dan fasilitas ${first.facilities}.`,
      );
    }

    return Response.json({ answer: parts.join(" ") });
  } catch (error) {
    console.error("Chat catalog lookup failed:", error);
    return Response.json(
      {
        error:
          "Informasi katalog sedang tidak dapat diakses. Coba lagi sebentar ya.",
      },
      { status: 500 },
    );
  }
}
