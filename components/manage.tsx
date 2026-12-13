import Form from "./form";
import { Row, all, money } from "@/lib/db";
export function Field({
  name,
  label,
  type = "text",
  value,
  required = true,
}: {
  name: string;
  label: string;
  type?: string;
  value?: string | number;
  required?: boolean;
}) {
  return (
    <label>
      {label}
      <input type={type} name={name} defaultValue={value} required={required} />
    </label>
  );
}
export function Select({
  name,
  label,
  options,
  value,
}: {
  name: string;
  label: string;
  options: (string | [string | number, string | number])[];
  value?: string | number;
}) {
  return (
    <label>
      {label}
      <select name={name} defaultValue={value}>
        {options.map((o) => {
          const [k, v] = Array.isArray(o) ? o : [o, o];
          return (
            <option key={k} value={k}>
              {v}
            </option>
          );
        })}
      </select>
    </label>
  );
}
export function Property({ p, u }: { p?: Row; u: Row }) {
  return (
    <Form
      op="property"
      values={{ pid: p?.id || "", tab: "properti" }}
      label="Simpan properti"
    >
      <Field name="name" label="Nama properti" value={p?.name} />
      <Select
        name="kind"
        label="Jenis"
        options={["Kos", "Hotel", "Penginapan"]}
        value={p?.kind}
      />
      <Field
        name="location"
        label="Alamat"
        value={p?.location}
        required={false}
      />
      <Field
        name="contact"
        label="Kontak dan instruksi transfer"
        value={p?.contact}
        required={false}
      />
      <Field
        name="facilities"
        label="Fasilitas termasuk"
        value={p?.facilities}
      />
      <Field
        name="reminder"
        label="Ingatkan akhir kontrak (hari)"
        type="number"
        value={p?.reminder ?? 30}
      />
      {u.role === "Admin" && (
        <Select
          label="Pemilik"
          name="owner"
          value={p?.owner || 0}
          options={[
            [0, "Belum ditugaskan"],
            ...all(
              "SELECT id,name FROM users WHERE role IN ('Admin','Pemilik')",
            ).map((r) => [r.id, r.name] as [number | string, number | string]),
          ]}
        />
      )}
      <label className="check">
        <input
          type="checkbox"
          name="published"
          defaultChecked={!!p?.published}
        />
        Tampilkan dalam katalog
      </label>
    </Form>
  );
}
export function Manage({ props, u }: { props: Row[]; u: Row }) {
  return (
    <>
      <details>
        <summary>Tambah properti</summary>
        <Property u={u} />
      </details>
      {props.map((p) => {
        const types = all("SELECT * FROM types WHERE pid=?", p.id);
        const v = { pid: p.id, tab: "properti" };
        return (
          <section className="panel" key={p.id}>
            <h2>{p.name}</h2>
            <p>
              {p.kind} · {p.published ? "Dipublikasikan" : "Diarsipkan"}
            </p>
            <details>
              <summary>Profil dan publikasi</summary>
              <Property p={p} u={u} />
              <Form op="photo" values={v} label="Simpan foto">
                <label>
                  Foto katalog (PNG atau JPEG, maks. 3 MB)
                  <input
                    name="file"
                    type="file"
                    accept="image/png,image/jpeg"
                    required
                  />
                </label>
                <Field name="alt" label="Deskripsi foto" />
              </Form>
            </details>
            {[...types, undefined].map((t) => (
              <details key={t?.id || 0}>
                <summary>{t ? "Ubah " + t.name : "Tambah tipe kamar"}</summary>
                <Form
                  op="type"
                  values={{ ...v, tid: t?.id || "" }}
                  label="Simpan tipe"
                >
                  <Field name="name" label="Nama tipe" value={t?.name} />
                  <Field
                    name="size"
                    label="Ukuran dan fasilitas khusus"
                    value={t?.size}
                  />
                  <Field
                    name="price"
                    label="Harga (Rp)"
                    type="number"
                    value={t?.price}
                  />
                  <Select
                    name="unit"
                    label="Satuan"
                    options={["tahun", "malam"]}
                    value={t?.unit}
                  />
                </Form>
              </details>
            ))}
            {types.map((t) => {
              const rooms = all(
                "SELECT * FROM rooms WHERE tid=? ORDER BY num",
                t.id,
              );
              const fields = { ...v, tid: t.id };
              return (
                <div key={t.id}>
                  <h3>{t.name}</h3>
                  <details>
                    <summary>Unit kamar ({rooms.length})</summary>
                    <p>
                      {rooms
                        .map((r) => r.num + (r.repair ? " (perbaikan)" : ""))
                        .join(" · ")}
                    </p>
                    <Form op="room" values={fields} label="Simpan unit">
                      <Field name="num" label="Nomor kamar baru atau lama" />
                      <label className="check">
                        <input type="checkbox" name="repair" />
                        Dalam perbaikan
                      </label>
                    </Form>
                  </details>
                  <details>
                    <summary>Jadwal perbaikan</summary>
                    {all(
                      "SELECT m.*,r.num FROM maintenance m JOIN rooms r ON r.id=m.rid WHERE r.tid=?",
                      t.id,
                    ).map((m) => (
                      <p key={m.id}>
                        {m.num} · {m.start} — {m.end}
                      </p>
                    ))}
                    <Form
                      op="maintenance"
                      values={fields}
                      label="Jadwalkan perbaikan"
                    >
                      <Select
                        name="rid"
                        label="Kamar"
                        options={rooms.map((r) => [r.id, r.num])}
                      />
                      <Field name="start" label="Mulai" type="date" />
                      <Field name="end" label="Siap kembali" type="date" />
                    </Form>
                  </details>
                  <details>
                    <summary>Promosi kamar</summary>
                    {all("SELECT * FROM promos WHERE tid=?", t.id).map((d) => (
                      <p key={d.id}>
                        {d.value} {d.kind} · {d.start} — {d.end}
                      </p>
                    ))}
                    <Form op="promo" values={fields} label="Tambah promosi">
                      <Select
                        name="kind"
                        label="Jenis diskon"
                        options={["persen", "rupiah"]}
                      />
                      <Field name="value" label="Nilai" type="number" />
                      <Field name="start" label="Berlaku mulai" type="date" />
                      <Field name="end" label="Berlaku hingga" type="date" />
                    </Form>
                  </details>
                  <details>
                    <summary>Catat penghuni lama</summary>
                    <Form
                      op="migrate"
                      values={{ ...fields, length: 1 }}
                      label="Simpan penghuni"
                    >
                      <Field name="resident" label="Nama penghuni" />
                      <Select
                        name="rid"
                        label="Kamar"
                        options={rooms.map((r) => [r.id, r.num])}
                      />
                      <Field name="start" label="Awal kontrak" type="date" />
                      <Field name="end" label="Akhir kontrak" type="date" />
                    </Form>
                  </details>
                </div>
              );
            })}
          </section>
        );
      })}
    </>
  );
}
export function Booking({ b, staff }: { b: Row; staff: boolean }) {
  const v = { bid: b.id, pid: b.pid, tab: "pesanan" };
  const waiting = b.status === "Menunggu pembayaran",
    review = b.status === "Menunggu verifikasi";
  return (
    <details className="order">
      <summary>
        <span>
          {b.id} · {b.property} / {b.num}
        </span>
        <b>{b.status}</b>
      </summary>
      <p>
        {b.resident} · {b.start} hingga {b.end}
      </p>
      <p>
        Harga {money(b.base)} · Diskon {money(b.discount)} · Total{" "}
        <strong>{money(b.total)}</strong>
      </p>
      {waiting && (
        <p>
          Tenggat bayar{" "}
          {new Date(Number(b.deadline)).toLocaleString("id-ID", {
            timeZone: "Asia/Jakarta",
          })}{" "}
          WIB. {b.contact || "Hubungi pengelola untuk instruksi transfer."}
        </p>
      )}
      {b.mime && <a href={"/api/bukti/" + b.id}>Unduh bukti pembayaran</a>}
      {waiting && !staff && (
        <Form op="proof" values={v} label="Kirim bukti">
          <label>
            Bukti transfer (JPEG, PNG, PDF · maks. 3 MB)
            <input
              type="file"
              name="file"
              accept="image/jpeg,image/png,application/pdf"
              required
            />
          </label>
        </Form>
      )}
      {review && staff && (
        <>
          <Form op="approve" values={v} label="Setujui pembayaran" />
          <Form op="reject" values={v} label="Minta bukti pengganti">
            <Field name="reason" label="Alasan" />
            <Field
              name="hours"
              label="Tenggat baru (jam)"
              type="number"
              value={24}
            />
          </Form>
        </>
      )}
      {staff && b.status === "Terkonfirmasi" && (
        <Form op="in" values={v} label="Check-in penghuni" />
      )}
      {staff && b.status === "Dihuni" && (
        <>
          <Form op="guest" values={v} label="Catat kunjungan">
            <Field name="name" label="Nama tamu" />
          </Form>
          {all("SELECT * FROM guests WHERE bid=?", b.id).map((g) => (
            <div key={g.id}>
              <p>
                {g.name} · {g.arrival} · {g.departure || "Masih berkunjung"}
              </p>
              {!g.departure && (
                <Form
                  op="leave"
                  values={{ ...v, gid: g.id }}
                  label="Catat tamu keluar"
                />
              )}
            </div>
          ))}
          <Form op="out" values={v} label="Check-out penghuni">
            <label className="check">
              <input type="checkbox" name="repair" />
              Kamar perlu perbaikan
            </label>
          </Form>
        </>
      )}
      {(waiting || review || (staff && b.status === "Terkonfirmasi")) && (
        <details>
          <summary>Batalkan pesanan</summary>
          <Form op="cancel" values={v} label="Konfirmasi pembatalan">
            <Field name="reason" label="Alasan dan keputusan pengembalian" />
            {b.paid && (
              <Field
                name="refund"
                label="Dana sudah dikembalikan (Rp)"
                type="number"
                value={0}
              />
            )}
          </Form>
        </details>
      )}
      {all("SELECT * FROM snapshots WHERE bid=?", b.id).map((s) => (
        <p key={s.bid}>
          {s.typename} · Tarif disepakati {money(s.rate)} / {s.unit}
        </p>
      ))}
      {staff && b.status === "Selesai" && (
        <details>
          <summary>Buku tamu</summary>
          {all("SELECT * FROM guests WHERE bid=?", b.id).map((g) => (
            <p key={g.id}>
              {g.name} · Masuk {g.arrival} · Keluar {g.departure}
            </p>
          ))}
        </details>
      )}
      <h3>Riwayat</h3>
      {all("SELECT * FROM history WHERE bid=? ORDER BY id", b.id).map((h) => (
        <p key={h.id}>
          {String(h.at).slice(0, 10)} · {h.event}
        </p>
      ))}
    </details>
  );
}
