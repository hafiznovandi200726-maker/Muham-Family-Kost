import Form from "./form";
import {
  PHOTO_CATEGORIES,
  Row,
  all,
  hasAdminAccess,
  money,
  paymentStatusLabel,
  photoCategoryLabel,
  statusLabel,
  today,
  unitLabel,
} from "@/lib/db";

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
  value?: string | number | null;
  required?: boolean;
}) {
  return (
    <label>
      {label}
      <input
        type={type}
        name={name}
        defaultValue={value ?? undefined}
        required={required}
      />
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
  value?: string | number | null;
}) {
  return (
    <label>
      {label}
      <select name={name} defaultValue={value ?? undefined}>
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

export async function Property({ p, u }: { p?: Row; u: Row }) {
  const isAdmin = hasAdminAccess(u);
  const ownerCandidates = isAdmin
    ? await all(
        "SELECT id, name FROM users WHERE role IN ('admin','pemilik') ORDER BY id",
      )
    : [];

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
      <Select
        name="segment"
        label="Kategori penghuni"
        options={["Kos Putra", "Kos Putri", "Kos Campur", "Umum"]}
        value={p?.segment || "Kos Putra"}
      />
      <Field
        name="address"
        label="Alamat"
        value={p?.address}
        required={false}
      />
      <Field
        name="maps_url"
        label="Tautan Google Maps"
        value={p?.maps_url}
        required={false}
      />
      <Field
        name="description"
        label="Deskripsi"
        value={p?.description}
        required={false}
      />
      <Field
        name="contact_whatsapp"
        label="Kontak WhatsApp"
        value={p?.contact_whatsapp}
        required={false}
      />
      <Field
        name="bank_info"
        label="Rekening transfer"
        value={p?.bank_info}
        required={false}
      />
      <Field
        name="payment_terms"
        label="Ketentuan pembayaran"
        value={p?.payment_terms}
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
        value={p?.reminder_days ?? 30}
      />
      {isAdmin && (
        <Select
          label="Pemilik"
          name="owner"
          value={p?.owner_id || 0}
          options={[
            [0, "Belum ditugaskan"],
            ...ownerCandidates.map(
              (r) =>
                [Number(r.id), String(r.name)] as [number, string],
            ),
          ]}
        />
      )}
      <label className="check">
        <input
          type="checkbox"
          name="published"
          defaultChecked={!!p?.is_published}
        />
        Tampilkan dalam katalog
      </label>
    </Form>
  );
}

export async function Manage({ props, u }: { props: Row[]; u: Row }) {
  return (
    <>
      <details>
        <summary>Tambah properti</summary>
        <Property u={u} />
      </details>
      {await Promise.all(
        props.map(async (p) => {
          const pid = Number(p.id);
          const [typeRows, photoRows] = await Promise.all([
            all(
              "SELECT * FROM room_types WHERE property_id=? ORDER BY id",
              pid,
            ),
            all(
              "SELECT id, category, alt FROM property_photos WHERE property_id=? ORDER BY id",
              pid,
            ),
          ]);
          const v = { pid, tab: "properti" };
        return (
          <section className="panel" key={pid}>
            <h2>{p.name}</h2>
            <p>
              {p.kind} · {p.is_published ? "Dipublikasikan" : "Diarsipkan"}
            </p>
            <details>
              <summary>Profil dan publikasi</summary>
              <Property p={p} u={u} />
              {photoRows.map((ph) => (
                <div key={ph.id}>
                  <p>
                    {photoCategoryLabel(String(ph.category))} · {ph.alt}
                  </p>
                  <Form
                    op="delete_photo"
                    values={{ ...v, fid: Number(ph.id) }}
                    label="Hapus foto"
                  />
                </div>
              ))}
              <Form op="photo" values={v} label="Tambah foto">
                <Select
                  name="category"
                  label="Kategori foto"
                  options={PHOTO_CATEGORIES}
                  value="kamar"
                />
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
            {[...typeRows, undefined].map((t) => (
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
                    value={t?.size_info}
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
                    options={[
                      ["tahunan", "tahun"],
                      ["bulanan", "bulan"],
                      ["harian", "malam"],
                    ]}
                    value={t?.billing_unit || "tahunan"}
                  />
                </Form>
              </details>
            ))}
            {await Promise.all(
              typeRows.map(async (t) => {
                const [roomRows, maintRows, promoRows] = await Promise.all([
                  all(
                    "SELECT * FROM rooms WHERE property_id=? AND room_type=? ORDER BY room_number",
                    pid,
                    String(t.name),
                  ),
                  all(
                    `SELECT m.id, m.start_date, m.end_date, r.room_number
                     FROM room_maintenance m
                     JOIN rooms r ON r.id = m.room_id
                     WHERE r.property_id=? AND r.room_type=?
                     ORDER BY m.id`,
                    pid,
                    String(t.name),
                  ),
                  all(
                    "SELECT * FROM promos WHERE property_id=? AND room_type=? ORDER BY id",
                    pid,
                    String(t.name),
                  ),
                ]);
                const fields = { ...v, tid: Number(t.id) };
              return (
                <div key={t.id}>
                  <h3>{t.name}</h3>
                  <details>
                    <summary>Unit kamar ({roomRows.length})</summary>
                    <p>
                      {roomRows
                        .map(
                          (r) =>
                            r.room_number +
                            (r.status === "perbaikan"
                              ? " (perbaikan)"
                              : r.status === "dihuni"
                                ? " (dihuni)"
                                : ""),
                        )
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
                    {maintRows.map((m) => (
                      <p key={m.id}>
                        {m.room_number} · {m.start_date} — {m.end_date}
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
                        options={roomRows.map(
                          (r) =>
                            [Number(r.id), String(r.room_number)] as [
                              number,
                              string,
                            ],
                        )}
                      />
                      <Field name="start" label="Mulai" type="date" />
                      <Field name="end" label="Siap kembali" type="date" />
                    </Form>
                  </details>
                  <details>
                    <summary>Promosi kamar</summary>
                    {promoRows.map((d) => (
                      <p key={d.id}>
                        {d.value} {d.kind} · {d.start_date} — {d.end_date}
                      </p>
                    ))}
                    <Form op="promo" values={fields} label="Tambah promosi">
                      <Select
                        name="kind"
                        label="Jenis diskon"
                        options={["persen", "rupiah"]}
                      />
                      <Field name="value" label="Nilai" type="number" />
                      <Field
                        name="start"
                        label="Berlaku mulai"
                        type="date"
                      />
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
                        options={roomRows.map(
                          (r) =>
                            [Number(r.id), String(r.room_number)] as [
                              number,
                              string,
                            ],
                        )}
                      />
                      <Field
                        name="start"
                        label="Awal kontrak"
                        type="date"
                      />
                      <Field name="end" label="Akhir kontrak" type="date" />
                    </Form>
                  </details>
                </div>
              );
              }),
            )}
          </section>
          );
        }),
      )}
    </>
  );
}

export async function Booking({ b, staff }: { b: Row; staff: boolean }) {
  const bid = String(b.id);
  const dbId = Number(b.db_id);
  const v = { bid, pid: Number(b.pid), tab: "pesanan" };
  const status = String(b.status);
  const statusText = statusLabel(status);
  const waiting = status === "menunggu_bayar",
    review = status === "menunggu_verifikasi";

  const [guestRows, historyRows] = await Promise.all([
    staff && (status === "checkin" || status === "checkout")
      ? all("SELECT * FROM guest_logs WHERE booking_id=? ORDER BY id", dbId)
      : Promise.resolve([]),
    all("SELECT * FROM booking_history WHERE booking_id=? ORDER BY id", dbId),
  ]);
  const transferInfo = [b.contact_whatsapp, b.bank_info]
    .filter(Boolean)
    .join(" · ");

  return (
    <details className="order">
      <summary>
        <span>
          {b.id} · {b.property} / {b.room_number}
        </span>
        <b>{statusText}</b>
      </summary>
      <p>
        {b.resident_name} · {b.start_date} hingga {b.end_date}
      </p>
      <p>
        Harga {money(b.base_price)} · Diskon {money(b.discount_amount)} · Total{" "}
        <strong>{money(b.total_price)}</strong>
        {b.payment_status && (
          <>
            {" · "}Pembayaran: <strong>{paymentStatusLabel(String(b.payment_status))}</strong>
          </>
        )}
      </p>
      {waiting && (
        <p>
          Tenggat bayar{" "}
          {new Date(Number(b.payment_deadline)).toLocaleString("id-ID", {
            timeZone: "Asia/Jakarta",
          })}{" "}
          WIB. {transferInfo || "Hubungi pengelola untuk instruksi transfer."}{" "}
          {b.payment_terms ? String(b.payment_terms) : ""}
        </p>
      )}
      {waiting && b.rejection_reason && (
        <p>Catatan penolakan: {b.rejection_reason}</p>
      )}
      {status === "batal" && String(b.refund_status) === "pending_transfer" && (
        <p>
          Keputusan pengembalian: Disetujui{" "}
          <strong>{money(b.refund_amount)}</strong> · Status pelaksanaan:{" "}
          <strong>Belum ditransfer</strong>
        </p>
      )}
      {status === "batal" && String(b.refund_status) === "completed" && (
        <p>
          Pengembalian dana selesai: <strong>{money(b.refund_amount)}</strong>{" "}
          · Ditransfer pada {b.refund_date}
          {b.refund_processor_name
            ? " oleh " + String(b.refund_processor_name)
            : ""}
        </p>
      )}
      {status === "batal" &&
        b.paid_date &&
        Number(b.refund_approved || 0) === 0 && (
          <p>Keputusan pengembalian: Tidak ada pengembalian dana.</p>
        )}
      {b.proof_mime && <a href={"/api/bukti/" + b.id}>Unduh bukti pembayaran</a>}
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
      {staff && status === "lunas" && (
        <Form op="in" values={v} label="Check-in penghuni" />
      )}
      {staff && status === "checkin" && (
        <>
          <Form op="guest" values={v} label="Catat kunjungan">
            <Field name="name" label="Nama tamu" />
          </Form>
          {guestRows.map((g) => (
            <div key={g.id}>
              <p>
                {g.guest_name} · {g.check_in_time} ·{" "}
                {g.check_out_time || "Masih berkunjung"}
              </p>
              {!g.check_out_time && (
                <Form
                  op="leave"
                  values={{ ...v, gid: Number(g.id) }}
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
      {(waiting || review || (staff && status === "lunas")) && (
        <details>
          <summary>Batalkan pesanan</summary>
          <Form op="cancel" values={v} label="Konfirmasi pembatalan">
            <Field name="reason" label="Alasan dan keputusan pengembalian" />
            {b.paid_date && (
              <>
                <Select
                  name="refund_decision"
                  label="Keputusan pengembalian dana"
                  options={[
                    ["approve", "Setujui pengembalian dana (belum ditransfer)"],
                    ["none", "Tidak ada pengembalian dana"],
                  ]}
                  value="approve"
                />
                <Field
                  name="refund"
                  label="Nominal pengembalian disetujui (Rp)"
                  type="number"
                  value={Number(b.total_price)}
                  required={false}
                />
              </>
            )}
          </Form>
        </details>
      )}
      {staff &&
        status === "batal" &&
        String(b.refund_status) === "pending_transfer" && (
          <details>
            <summary>Catat pelaksanaan pengembalian dana</summary>
            <Form
              op="process_refund"
              values={v}
              label="Tandai dana sudah ditransfer"
            >
              <Field
                name="refund_date"
                label="Tanggal transfer pengembalian"
                type="date"
                value={today()}
              />
              <Field
                name="refund"
                label="Nominal ditransfer (Rp)"
                type="number"
                value={Number(b.refund_amount)}
              />
              <Field
                name="notes"
                label="Catatan transfer / referensi"
                required={false}
              />
            </Form>
          </details>
        )}
      {b.type_snapshot && (
        <p>
          {b.type_snapshot} · Tarif disepakati {money(b.rate_snapshot)} /{" "}
          {unitLabel(String(b.unit_snapshot))}
        </p>
      )}
      {staff && status === "checkout" && (
        <details>
          <summary>Buku tamu</summary>
          {guestRows.map((g) => (
            <p key={g.id}>
              {g.guest_name} · Masuk {g.check_in_time} · Keluar{" "}
              {g.check_out_time}
            </p>
          ))}
        </details>
      )}
      <h3>Riwayat</h3>
      {historyRows.map((h) => (
        <p key={h.id}>
          {String(h.created_at).slice(0, 10)} · {h.event}
        </p>
      ))}
    </details>
  );
}
