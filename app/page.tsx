import Gallery from "@/components/gallery";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowUpRight,
  ArrowRight,
  Layers3,
  Expand,
  KeyRound,
  Banknote,
  Droplets,
  Sparkles,
  Wrench,
  ShieldCheck,
  Cctv,
} from "lucide-react";
import SearchBar from "@/components/search";
import { initDb, money, one, unitLabel } from "@/lib/db";

const facilities = [
  [Droplets, "Air bersih", "Pasokan air untuk kebutuhan harian."],
  [Sparkles, "Kebersihan", "Biaya kebersihan sudah termasuk sewa."],
  [Wrench, "Perbaikan kamar", "Dukungan perbaikan selama masa tinggal."],
  [ShieldCheck, "Keamanan", "Layanan keamanan di lingkungan kos."],
  [Cctv, "CCTV", "Pemantauan area bersama."],
] as const;

export default async function Home() {
  await initDb();

  const p = await one("SELECT * FROM properties WHERE id=1 AND is_published=1");
  const [t, countRow] = await Promise.all([
    p
      ? one("SELECT * FROM room_types WHERE property_id=1 ORDER BY id LIMIT 1")
      : Promise.resolve(undefined),
    one("SELECT count(*) n FROM rooms WHERE property_id=1"),
  ]);
  const roomCount = Number(countRow?.n ?? 0);
  const unit = unitLabel(String(t?.billing_unit || "tahunan"));

  return (
    <>
      <section className="wrap hero">
        <div className="herocopy">
          <div className="eyebrow">
            <span /> HUNIAN KOS TAHUNAN
          </div>
          <h1>
            Temukan ruang
            <br />
            untuk <em>pulang.</em>
          </h1>
          <p>
            Hunian kosongan dengan fasilitas terawat dan biaya sewa yang jelas.
            Pilih kamar yang sesuai untukmu.
          </p>
          <div className="searchtitle">
            <span />
            Cek ketersediaan kamar
          </div>
          <SearchBar />
        </div>
        <Gallery name={String(p?.name || "Hunian kos")} />
      </section>
      <section className="band">
        <div className="wrap metrics">
          {[
            [Layers3, roomCount + " kamar", "Total unit hunian"],
            [Expand, "3 × 4 meter", "Luas ruang kamar"],
            [KeyRound, "Kosongan", "Tipe kamar"],
            [
              Banknote,
              t ? money(t.price) : "Lihat katalog",
              "Tarif per " + unit,
            ],
          ].map(([I, title, desc]) => {
            const Icon = I as typeof Layers3;
            return (
              <div className="metric" key={String(desc)}>
                <Icon />
                <div>
                  <strong>{String(title)}</strong>
                  <small>{String(desc)}</small>
                </div>
              </div>
            );
          })}
        </div>
      </section>
      <section className="wrap section" id="koleksi">
        <div className="kicker">
          <span />
          KATALOG KAMAR
        </div>
        <div className="sectionhead">
          <h2>Pilihan kamar</h2>
          <Link href="/kamar">
            Lihat katalog <ArrowUpRight size={16} />
          </Link>
        </div>
        {t && p ? (
          <div className="feature">
            <Image
              src="/images/kos-5462.webp"
              width={1000}
              height={667}
              alt="Interior kamar kos dengan tempat tidur dan lemari"
            />
            <div>
              <div className="eyebrow">
                <span />
                {p.kind}
              </div>
              <h3>{t.name}</h3>
              <p>{t.size_info}. Atur ruang sesuai kebutuhanmu.</p>
              <strong>
                {money(t.price)} / {unit}
              </strong>
              <Link className="btn" href="/kamar">
                Lihat kamar <ArrowRight size={16} />
              </Link>
            </div>
          </div>
        ) : (
          <p>Katalog sedang diperbarui.</p>
        )}
      </section>
      <section className="wrap section" id="fasilitas">
        <div className="kicker">
          <span />
          FASILITAS KOS
        </div>
        <h2>Termasuk dalam sewa</h2>
        <div className="tiles">
          {facilities
            .filter(
              ([, name]) =>
                p &&
                String(p.facilities)
                  .toLowerCase()
                  .includes(name.split(" ")[0].toLowerCase()),
            )
            .map(([Icon, name, desc]) => (
              <article key={name}>
                <Icon />
                <h3>{name}</h3>
                <p>{desc}</p>
              </article>
            ))}
        </div>
      </section>
      <section className="wrap section" id="panduan">
        <div className="kicker">
          <span />
          PANDUAN PENGHUNI
        </div>
        <h2>Sebelum memesan</h2>
        {[
          [
            "Bagaimana cara memesan kamar?",
            "Pilih tanggal dan durasi, masuk ke akun Anda, lalu konfirmasi kamar dan total sewa.",
          ],
          [
            "Bagaimana cara membayar?",
            "Periksa instruksi pengelola pada pesanan, transfer sesuai total, lalu unggah bukti untuk diverifikasi.",
          ],
          [
            "Apakah listrik termasuk?",
            "Ketentuan listrik belum tercatat. Konfirmasikan kepada pengelola sebelum memesan.",
          ],
        ].map(([q, a]) => (
          <details key={q}>
            <summary>
              {q}
              <ArrowDownRight size={18} />
            </summary>
            <p>{a}</p>
          </details>
        ))}
      </section>
    </>
  );
}
