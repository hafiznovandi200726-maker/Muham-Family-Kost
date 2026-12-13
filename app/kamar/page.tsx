import Image from "next/image";
import Link from "next/link";
import {
  all,
  available,
  initDb,
  money,
  one,
  period,
  price,
  today,
  unitLabel,
  user,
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
            p.name AS property, p.facilities, p.address, p.description,
            p.contact_whatsapp, p.bank_info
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

  const [roomsList, a, photo, u] = await Promise.all([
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
      ? one(
          "SELECT alt FROM property_photos WHERE property_id=?",
          Number(t.property_id),
        )
      : Promise.resolve(undefined),
    user(),
  ]);
  const unit = t ? unitLabel(String(t.billing_unit)) : "tahun";
  const contactText = [t?.contact_whatsapp, t?.bank_info]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="wrap section">
      <div className="kicker">MUHAM FAMILY KOST</div>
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
                  ? "/api/foto/" + t.property_id
                  : "/images/muham-family-kost-room.jpg"
              }
              alt={String(
                photo?.alt ||
                  "Interior kamar Muham Family Kost dengan tempat tidur dan kipas angin",
              )}
              width={1000}
              height={667}
            />
            <div>
              <div className="kicker">{t.property}</div>
              <h2>{t.name}</h2>
              <p>{t.size_info}</p>
              <p>{t.facilities}</p>
              {t.address && <p>{t.address}</p>}
              {contactText && <p>Kontak pengelola · {contactText}</p>}
              <strong>
                {money(t.price)} / {unit}
              </strong>
            </div>
          </div>
          {end ? (
            <div className="panel">
              <h2>Ringkasan sewa</h2>
              <p>
                {start} hingga {end} · {roomsList.length} kamar tersedia
              </p>
              <p>
                Harga dasar {money(a.base)} · Potongan {money(a.discount)}
              </p>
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
