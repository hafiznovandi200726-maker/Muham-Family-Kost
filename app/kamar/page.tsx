import {
  all,
  one,
  available,
  period,
  price,
  money,
  today,
  user,
} from "@/lib/db";
import Image from "next/image";
import Link from "next/link";
import Form from "@/components/form";
import SearchBar from "@/components/search";
export const metadata = { title: "Katalog kamar" };
export default async function Catalog({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const q = await searchParams;
  const types = all(
    "SELECT t.*,p.name property,p.facilities,p.location,p.contact FROM types t JOIN props p ON p.id=t.pid WHERE p.published=1",
  );
  const t = types.find((t) => String(t.id) === q.tipe) || types[0];
  const start = q.mulai || today(),
    len = Number(q.durasi || 1);
  let end = "";
  try {
    if (t && start >= today()) end = period(start, len, String(t.unit));
  } catch {}
  const rooms = end ? available(Number(t.id), start, end) : [];
  const a = t ? price(t, len) : null;
  const photo = t && one("SELECT alt FROM photos WHERE pid=?", t.pid);
  const u = await user();
  return (
    <div className="wrap section">
      <div className="kicker">MUHAM FAMILY KOST</div>
      <h1>Katalog kamar</h1>
      <div className="links">
        {types.map((x) => (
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
            unit={String(t.unit)}
          />
          <div className="feature catalog">
            <Image
              src={
                photo
                  ? "/api/foto/" + t.pid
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
              <p>{t.size}</p>
              <p>{t.facilities}</p>
              {t.location && <p>{t.location}</p>}
              {t.contact && <p>Kontak pengelola · {t.contact}</p>}
              <strong>
                {money(t.price)} / {t.unit}
              </strong>
            </div>
          </div>
          {end ? (
            <div className="panel">
              <h2>Ringkasan sewa</h2>
              <p>
                {start} hingga {end} · {rooms.length} kamar tersedia
              </p>
              <p>
                Harga dasar {money(a.base)} · Potongan {money(a.discount)}
              </p>
              <h3>Total {money(a.total)}</h3>
              {rooms.length ? (
                u ? (
                  <Form
                    op="book"
                    label="Konfirmasi pesanan"
                    values={{
                      pid: t.pid,
                      tid: t.id,
                      start,
                      length: len,
                      total: a.total,
                    }}
                  >
                    <label>
                      Nomor kamar
                      <select name="rid">
                        {rooms.map((r) => (
                          <option value={r.id} key={r.id}>
                            Kamar {r.num}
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
