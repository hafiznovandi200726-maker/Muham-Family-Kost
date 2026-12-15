import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import {
  all,
  available,
  initDb,
  money,
  period,
  photoCategoryLabel,
  price,
  safeHttpUrl,
  today,
  unitLabel,
  user,
  whatsappHref,
} from "@/lib/db";
import Form from "@/components/form";
import SearchBar from "@/components/search";

export const metadata = { title: "Katalog kamar" };

export default async function Catalog({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  await initDb();
  const q = await searchParams;
  const typeList = await all(
    `SELECT t.id, t.property_id, t.name, t.size_info, t.price, t.billing_unit,
            p.name AS property, p.segment AS property_segment,
            p.facilities, p.address, p.maps_url, p.description,
            p.contact_whatsapp, p.bank_info, p.payment_terms
     FROM room_types t
     JOIN properties p ON p.id = t.property_id
     WHERE p.is_published = 1
     ORDER BY t.id`,
  );

  const t = typeList.find((x) => String(x.id) === q.tipe) || typeList[0];
  const start = q.mulai || today(),
    len = Number(q.durasi || 1);
  let end = "";
  try {
    if (t && start >= today())
      end = period(start, len, String(t.billing_unit));
  } catch {}

  const [roomsList, a, photosList, u] = await Promise.all([
    end && t
      ? available(Number(t.property_id), String(t.name), start, end)
      : Promise.resolve([]),
    t
      ? price(
          {
            property_id: Number(t.property_id),
            name: String(t.name),
            price: Number(t.price),
          },
          len,
        )
      : Promise.resolve(null),
    t
      ? all(
          `SELECT id, category, alt
           FROM property_photos
           WHERE property_id=?
           ORDER BY CASE WHEN category = 'kamar' THEN 0 ELSE 1 END, id ASC`,
          Number(t.property_id),
        )
      : Promise.resolve([]),
    user(),
  ]);
  const photo = photosList[0];
  const unit = t ? unitLabel(String(t.billing_unit)) : "tahun";
  const mapsUrl = safeHttpUrl(t?.maps_url);
  const waUrl = whatsappHref(t?.contact_whatsapp);

  return (
    <div className="wrap section">
      <div className="kicker">
        {String(t?.property_segment || "KOS PUTRA").toUpperCase()} ·{" "}
        {String(t?.property || "MUHAM FAMILY KOST").toUpperCase()}
      </div>
      <h1>Katalog kamar</h1>
      <div className="links">
        {typeList.map((x) => (
          <Link key={x.id} href={"/kamar?tipe=" + x.id}>
            {x.property} · {x.name}
          </Link>
        ))}
      </div>
      {t && a ? (
        <>
          <SearchBar
            start={start}
            length={String(len)}
            tid={String(t.id)}
            unit={unit}
          />
          <div className="feature catalog">
            <Image
              src={
                photo
                  ? "/api/foto/" + t.property_id + "?foto=" + photo.id
                  : "/images/muham-family-kost-room.jpg"
              }
              alt={String(
                photo?.alt ||
                  "Interior kamar Muham Family Kost dengan tempat tidur dan kipas angin",
              )}
              width={1000}
              height={667}
              unoptimized={Boolean(photo)}
            />
            <div>
              <div className="kicker">
                {String(t.property_segment || "Kos Putra")} · {t.property}
              </div>
              <h2>{t.name}</h2>
              <p>{t.size_info}</p>
              {t.description && <p>{t.description}</p>}
              <p>Fasilitas: {t.facilities}</p>
              {t.address && <p>Alamat: {t.address}</p>}
              {t.bank_info && <p>Rekening resmi: {t.bank_info}</p>}
              {t.payment_terms && <p>Ketentuan: {t.payment_terms}</p>}
              {(mapsUrl || waUrl) && (
                <p className="links">
                  {mapsUrl && (
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Lokasi Google Maps <ArrowUpRight size={14} />
                    </a>
                  )}
                  {waUrl && (
                    <a href={waUrl} target="_blank" rel="noopener noreferrer">
                      WhatsApp {String(t.contact_whatsapp)}{" "}
                      <ArrowUpRight size={14} />
                    </a>
                  )}
                </p>
              )}
              <strong>
                {money(t.price)} / {unit}
              </strong>
            </div>
          </div>
          {photosList.length > 1 && (
            <div className="tiles">
              {photosList.map((ph) => (
                <article key={String(ph.id)}>
                  <Image
                    src={"/api/foto/" + t.property_id + "?foto=" + ph.id}
                    alt={String(ph.alt)}
                    width={600}
                    height={400}
                    unoptimized
                  />
                  <h3>{photoCategoryLabel(String(ph.category))}</h3>
                  <p>{ph.alt}</p>
                </article>
              ))}
            </div>
          )}
          {end ? (
            <div className="panel">
              <h2>Ringkasan sewa</h2>
              <p>
                {start} hingga {end} · {roomsList.length} kamar tersedia
              </p>
              <p>
                Harga dasar {money(a.base)} · Potongan {money(a.discount)}
              </p>
              {t.payment_terms && <p>{t.payment_terms}</p>}
              {t.bank_info && <p>Transfer ke rekening resmi: {t.bank_info}</p>}
              <h3>Total {money(a.total)}</h3>
              {roomsList.length ? (
                u ? (
                  <Form
                    op="book"
                    label="Konfirmasi pesanan"
                    values={{
                      pid: Number(t.property_id),
                      tid: Number(t.id),
                      start,
                      length: len,
                      total: a.total,
                    }}
                  >
                    <label>
                      Nomor kamar
                      <select name="rid">
                        {roomsList.map((r) => (
                          <option value={Number(r.id)} key={Number(r.id)}>
                            Kamar {r.room_number}
                          </option>
                        ))}
                      </select>
                    </label>
                  </Form>
                ) : (
                  <Link
                    className="btn"
                    href={
                      "/masuk?next=" +
                      encodeURIComponent(
                        "/kamar?" +
                          new URLSearchParams({
                            tipe: String(t.id),
                            mulai: start,
                            durasi: String(len),
                          }),
                      )
                    }
                  >
                    Masuk untuk memesan
                  </Link>
                )
              ) : (
                <p>Pilih periode lain untuk melihat ketersediaan.</p>
              )}
            </div>
          ) : (
            <p role="alert">
              Tanggal atau durasi tidak valid. Perbarui pencarian.
            </p>
          )}
        </>
      ) : (
        <p>Belum ada kamar yang dipublikasikan.</p>
      )}
    </div>
  );
}
