import Gallery, { type GalleryPhoto } from "@/components/gallery";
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
  BrushCleaning,
  Wrench,
  ShieldCheck,
  Cctv,
  Bath,
  Utensils,
  Sun,
  CircleParking,
  Zap,
  Wifi,
} from "lucide-react";
import SearchBar from "@/components/search";
import {
  all,
  initDb,
  money,
  one,
  photoCategoryLabel,
  safeHttpUrl,
  unitLabel,
  whatsappHref,
} from "@/lib/db";

export const dynamic = "force-dynamic";

const facilities = [
  [["air"], Droplets, "Air bersih", "Pasokan air bersih untuk kebutuhan harian."],
  [["kebersihan"], BrushCleaning, "Kebersihan", "Kebersihan lingkungan sudah termasuk sewa."],
  [["perbaikan"], Wrench, "Perbaikan kamar", "Dukungan perbaikan kamar selama masa tinggal."],
  [["keamanan"], ShieldCheck, "Keamanan", "Lingkungan kos yang tertib dan terjaga."],
  [["cctv"], Cctv, "CCTV", "Pemantauan kamera di area bersama."],
  [["kamar mandi"], Bath, "Kamar mandi", "Kamar mandi di luar kamar yang rutin dirawat."],
  [["dapur"], Utensils, "Dapur", "Dapur bersama yang dapat digunakan penghuni."],
  [["jemuran"], Sun, "Tempat jemuran", "Area jemuran pakaian khusus penghuni."],
  [["parkir"], CircleParking, "Parkir", "Area parkir kendaraan di lingkungan kos."],
  [["listrik"], Zap, "Listrik", "Instalasi listrik tersedia pada setiap unit kamar."],
  [["wi-fi", "wifi"], Wifi, "Wi-Fi", "Akses jaringan Wi-Fi di lingkungan kos."],
] as const;

export default async function Home() {
  await initDb();

  const [publishedProps, publishedTypes, countRow, dbPhotos] = await Promise.all([
    all("SELECT * FROM properties WHERE is_published=1 ORDER BY id"),
    all(
      `SELECT t.*, p.name AS property_name, p.kind AS property_kind, p.segment AS property_segment
       FROM room_types t
       JOIN properties p ON p.id = t.property_id
       WHERE p.is_published = 1
       ORDER BY t.id`,
    ),
    one(
      `SELECT count(*) n
       FROM rooms r
       JOIN properties p ON p.id = r.property_id
       WHERE p.is_published = 1`,
    ),
    all(
      `SELECT pp.id, pp.property_id, pp.category, pp.alt, p.name AS property_name
       FROM property_photos pp
       JOIN properties p ON p.id = pp.property_id
       WHERE p.is_published = 1
       ORDER BY CASE WHEN pp.category='depan' THEN 0 WHEN pp.category='kamar' THEN 1 ELSE 2 END, pp.id ASC`,
    ),
  ]);

  const primaryProp = publishedProps[0];
  const featuredType = publishedTypes[0];
  const roomCount = Number(countRow?.n ?? 0);
  const unit = unitLabel(String(featuredType?.billing_unit || "tahunan"));
  const primarySegment = String(primaryProp?.segment || "Kos Putra");
  const primaryMapsUrl = safeHttpUrl(primaryProp?.maps_url);
  const primaryWaUrl = whatsappHref(primaryProp?.contact_whatsapp);

  const galleryItems: GalleryPhoto[] | undefined = dbPhotos.length
    ? dbPhotos.map((ph) => ({
        src: `/api/foto/${ph.property_id}?foto=${ph.id}`,
        alt: String(ph.alt),
        label: photoCategoryLabel(String(ph.category)).toUpperCase(),
        name: String(ph.property_name),
      }))
    : undefined;

  const featuredRoomPhoto = dbPhotos.find(
    (ph) =>
      Number(ph.property_id) === Number(featuredType?.property_id) &&
      ph.category === "kamar",
  ) || dbPhotos.find((ph) => Number(ph.property_id) === Number(featuredType?.property_id));

  const featuredImgSrc = featuredRoomPhoto
    ? `/api/foto/${featuredRoomPhoto.property_id}?foto=${featuredRoomPhoto.id}`
    : "/images/kos-5462.webp";
  const featuredImgAlt = String(
    featuredRoomPhoto?.alt || "Interior kamar kos dengan tempat tidur dan lemari",
  );

  const combinedFacilities = publishedProps
    .map((x) => String(x.facilities || ""))
    .join(" ")
    .toLowerCase();

  return (
    <>
      <section className="wrap hero">
        <div className="herocopy">
          <div className="eyebrow">
            <span /> HUNIAN {primarySegment.toUpperCase()}
          </div>
          <h1>
            Temukan ruang
            <br />
            untuk <em>pulang.</em>
          </h1>
          <p>
            {String(
              primaryProp?.description ||
                "Hunian kos putra di Medan Selayang dengan fasilitas terawat dan biaya sewa yang jelas.",
            )}
          </p>
          <div className="searchtitle">
            <span />
            Cek ketersediaan kamar
          </div>
          <SearchBar />
        </div>
        <Gallery
          name={String(primaryProp?.name || "Muham Family Kost")}
          items={galleryItems}
        />
      </section>
      <section className="band">
        <div className="wrap metrics">
          {[
            [Layers3, roomCount + " kamar", "Total unit hunian"],
            [
              Expand,
              String(featuredType?.size_info || "3 × 4 meter")
                .split(",")[0]
                .trim(),
              "Luas ruang kamar",
            ],
            [
              KeyRound,
              publishedProps.length > 1
                ? publishedProps.length + " properti"
                : primarySegment,
              publishedProps.length > 1 ? "Properti aktif" : "Kategori hunian",
            ],
            [
              Banknote,
              featuredType ? money(featuredType.price) : "Lihat katalog",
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
        {featuredType && primaryProp ? (
          <>
            <div className="feature">
              <Image
                src={featuredImgSrc}
                width={1000}
                height={667}
                alt={featuredImgAlt}
                unoptimized={featuredImgSrc.startsWith("/api/")}
              />
              <div>
                <div className="eyebrow">
                  <span />
                  {String(featuredType.property_segment || primarySegment)} ·{" "}
                  {featuredType.property_name}
                </div>
                <h3>{featuredType.name}</h3>
                <p>{featuredType.size_info}. Atur ruang sesuai kebutuhanmu.</p>
                {primaryProp.address && <p>{primaryProp.address}</p>}
                <strong>
                  {money(featuredType.price)} / {unit}
                </strong>
                <Link className="btn" href={"/kamar?tipe=" + featuredType.id}>
                  Lihat kamar <ArrowRight size={16} />
                </Link>
              </div>
            </div>
            {publishedTypes.length > 1 && (
              <div className="tiles">
                {publishedTypes.slice(1).map((rt) => (
                  <article key={String(rt.id)}>
                    <small>
                      {String(rt.property_segment || "Kos")} ·{" "}
                      {rt.property_name}
                    </small>
                    <h3>{rt.name}</h3>
                    <p>
                      {rt.size_info} · {money(rt.price)} /{" "}
                      {unitLabel(String(rt.billing_unit))}
                    </p>
                    <Link href={"/kamar?tipe=" + rt.id}>
                      Pilih kamar <ArrowRight size={14} />
                    </Link>
                  </article>
                ))}
              </div>
            )}
          </>
        ) : (
          <p>Katalog sedang diperbarui.</p>
        )}
      </section>
      <section className="wrap section" id="fasilitas">
        <div className="kicker">
          <span />
          FASILITAS KOS
        </div>
        <h2>Fasilitas dalam kamar &amp; umum</h2>
        <div className="tiles">
          {facilities
            .filter(([keys]) =>
              keys.some((k) => combinedFacilities.includes(k)),
            )
            .map(([, Icon, name, desc]) => (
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
        <details>
          <summary>
            Bagaimana cara memesan kamar?
            <ArrowDownRight size={18} />
          </summary>
          <p>
            Pilih tanggal mulai dan durasi sewa, masuk ke akun Anda, lalu
            konfirmasi nomor kamar dan total pembayaran.
          </p>
        </details>
        <details>
          <summary>
            Bagaimana ketentuan dan prosedur pembayaran?
            <ArrowDownRight size={18} />
          </summary>
          <p>
            {String(
              primaryProp?.payment_terms ||
                "Wajib pembayaran penuh 100% melalui transfer rekening resmi sebelum batas waktu 24 jam.",
            )}{" "}
            {primaryProp?.bank_info
              ? `Rekening resmi: ${String(primaryProp.bank_info)}.`
              : ""}{" "}
            Setelah transfer, unggah bukti pembayaran di Area Akun untuk
            diverifikasi pengelola.
          </p>
        </details>
        <details>
          <summary>
            Di mana lokasi kos dan bagaimana menghubungi pengelola?
            <ArrowDownRight size={18} />
          </summary>
          <p>
            {primaryProp?.address ? `Alamat: ${String(primaryProp.address)}. ` : ""}
            {primaryProp?.contact_whatsapp
              ? `Kontak WhatsApp pengelola: ${String(primaryProp.contact_whatsapp)}.`
              : ""}
          </p>
          {(primaryMapsUrl || primaryWaUrl) && (
            <p className="links">
              {primaryMapsUrl && (
                <a
                  href={primaryMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Buka lokasi Google Maps <ArrowUpRight size={14} />
                </a>
              )}
              {primaryWaUrl && (
                <a
                  href={primaryWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Hubungi via WhatsApp <ArrowUpRight size={14} />
                </a>
              )}
            </p>
          )}
        </details>
      </section>
    </>
  );
}
