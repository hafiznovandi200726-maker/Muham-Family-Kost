import { redirect } from "next/navigation";
import Link from "next/link";
import Form from "@/components/form";
import { Field, Select, Manage, Booking } from "@/components/manage";
import {
  all,
  hasAdminAccess,
  initDb,
  money,
  one,
  refresh,
  roleLabel,
  statusFromLabel,
  statusLabel,
  today,
  user,
} from "@/lib/db";

export const metadata = { title: "Area akun", robots: { index: false } };

export default async function Account({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const u = await user();
  if (!u) redirect("/masuk");
  await initDb();
  await refresh();

  const q = await searchParams;
  const role = String(u.role).toLowerCase();
  const staff = hasAdminAccess(u);
  const tab = q.tab || (staff ? "laporan" : "pesanan");
  const tabs = [
    ...(staff ? ["laporan", "properti", "penghuni"] : []),
    "pesanan",
    "notifikasi",
    "profil",
    ...(staff ? ["pengguna"] : []),
  ];

  const from = q.from || "0000-00-00",
    to = q.to || "9999-99-99",
    date = q.date || today();

  const allProps = await all("SELECT * FROM properties ORDER BY id");
  const userProps = staff ? allProps : [];

  const scopedBookings = await all(
    `SELECT b.id AS db_id,
            b.booking_code AS id,
            b.customer_id,
            b.room_id,
            b.start_date,
            b.end_date,
            b.base_price,
            b.discount_amount,
            b.total_price,
            b.rate_snapshot,
            b.unit_snapshot,
            b.type_snapshot,
            b.status,
            b.payment_deadline,
            b.created_at,
            b.paid_date,
            b.rejection_reason,
            COALESCE(pay.refund_amount, b.refund_amount) AS refund_amount,
            COALESCE(pay.refund_date, b.refund_date) AS refund_date,
            pay.status AS payment_status,
            pay.refund_approved,
            pay.refund_status,
            rfu.name AS refund_processor_name,
            b.resident_name,
            pp.mime AS proof_mime,
            p.contact_whatsapp,
            p.bank_info,
            p.payment_terms,
            p.name AS property,
            p.id AS pid,
            p.owner_id,
            r.room_number
     FROM bookings b
     JOIN rooms r ON r.id = b.room_id
     JOIN properties p ON p.id = r.property_id
     LEFT JOIN payments pay ON pay.booking_id = b.id
     LEFT JOIN users rfu ON rfu.id = pay.refund_processed_by
     LEFT JOIN payment_proofs pp ON pp.id = (
       SELECT id FROM payment_proofs WHERE booking_id = b.id ORDER BY id DESC LIMIT 1
     )
     WHERE (? IN ('admin','pemilik') OR (?='customer' AND b.customer_id=?))
     ORDER BY b.id DESC`,
    role,
    role,
    Number(u.id),
  );

  const scoped = scopedBookings.filter(
    (b) => !q.pid || String(b.pid) === q.pid,
  );
  const statusFilter = q.status ? statusFromLabel(q.status) : "";
  const filtered = scoped.filter((b) => {
    const createdDay = String(b.created_at).slice(0, 10);
    return (
      createdDay >= from &&
      createdDay <= to &&
      (!statusFilter || b.status === statusFilter) &&
      (!q.code || String(b.id).includes(q.code))
    );
  });

  const paid = scoped.filter((b) => {
    if (!b.paid_date) return false;
    const paidDay = String(b.paid_date).slice(0, 10);
    return paidDay >= from && paidDay <= to;
  });

  const reportAgg = staff
    ? await one(
        `SELECT
           COALESCE(SUM(CASE WHEN pay.paid_date IS NOT NULL AND substr(pay.paid_date,1,10) BETWEEN ? AND ? THEN pay.amount ELSE 0 END), 0) AS total_received,
           COALESCE(SUM(CASE WHEN pay.refund_status = 'completed' AND pay.refund_date IS NOT NULL AND substr(pay.refund_date,1,10) BETWEEN ? AND ? THEN pay.refund_amount ELSE 0 END), 0) AS total_refunded,
           COALESCE(SUM(CASE WHEN pay.refund_status = 'pending_transfer' THEN pay.refund_amount ELSE 0 END), 0) AS pending_refund,
           COALESCE(AVG(CASE WHEN pay.paid_date IS NOT NULL AND substr(pay.paid_date,1,10) BETWEEN ? AND ? THEN pay.amount END), 0) AS avg_payment,
           COALESCE(MIN(CASE WHEN pay.paid_date IS NOT NULL AND substr(pay.paid_date,1,10) BETWEEN ? AND ? THEN pay.amount END), 0) AS min_payment,
           COALESCE(MAX(CASE WHEN pay.paid_date IS NOT NULL AND substr(pay.paid_date,1,10) BETWEEN ? AND ? THEN pay.amount END), 0) AS max_payment
         FROM bookings b
         JOIN rooms r ON r.id = b.room_id
         LEFT JOIN payments pay ON pay.booking_id = b.id
         WHERE (? = '' OR r.property_id = ?)`,
        from,
        to,
        from,
        to,
        from,
        to,
        from,
        to,
        from,
        to,
        q.pid || "",
        Number(q.pid || 0),
      )
    : undefined;
  const totalReceived = Number(reportAgg?.total_received ?? 0);
  const returned = Number(reportAgg?.total_refunded ?? 0);
  const pendingRefund = Number(reportAgg?.pending_refund ?? 0);
  const avgPayment = Math.round(Number(reportAgg?.avg_payment ?? 0));
  const minPayment = Number(reportAgg?.min_payment ?? 0);
  const maxPayment = Number(reportAgg?.max_payment ?? 0);

  const allScopedRooms = (await all("SELECT * FROM rooms ORDER BY room_number")).filter(
    (r) =>
      userProps.some((p) => Number(r.property_id) === Number(p.id)) &&
      (!q.pid || String(r.property_id) === q.pid),
  );
  const repairRooms = allScopedRooms.filter((r) => r.status === "perbaikan");

  const roomsList = (
    await all(
    `SELECT * FROM rooms r
     WHERE r.status != 'perbaikan'
       AND NOT EXISTS (
         SELECT 1 FROM room_maintenance m
         WHERE m.room_id = r.id AND m.start_date <= ? AND m.end_date > ?
       )
     ORDER BY r.room_number`,
    date,
    date,
  )).filter(
    (r) =>
      userProps.some((p) => Number(r.property_id) === Number(p.id)) &&
      (!q.pid || String(r.property_id) === q.pid),
  );

  const occupied = scoped.filter(
    (b) =>
      b.status === "checkin" &&
      String(b.start_date) <= date &&
      String(b.end_date) > date &&
      roomsList.some((r) => Number(r.id) === Number(b.room_id)),
  );
  const availableCount = Math.max(0, roomsList.length - occupied.length);

  const [notes, allUsers, myOwnerApps, ownerApps] = await Promise.all([
    all(
      "SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC",
      Number(u.id),
    ),
    staff
      ? all("SELECT id, name, email, role FROM users ORDER BY id")
      : Promise.resolve([]),
    role === "customer"
      ? all(
          "SELECT * FROM owner_applications WHERE user_id=? ORDER BY id DESC LIMIT 1",
          Number(u.id),
        )
      : Promise.resolve([]),
    staff
      ? all(
          `SELECT oa.id, oa.user_id, oa.full_name, oa.phone, oa.id_number, oa.id_number_masked,
                  oa.property_name, oa.property_address, oa.notes, oa.status,
                  oa.review_note, oa.created_at, u.email
           FROM owner_applications oa
           JOIN users u ON u.id = oa.user_id
           ORDER BY CASE WHEN oa.status = 'pending' THEN 0 ELSE 1 END, oa.id DESC`,
        )
      : Promise.resolve([]),
  ]);
  const myOwnerApp = myOwnerApps[0];

  return (
    <div className="wrap section">
      <div className="kicker">{roleLabel(role)}</div>
      <h1>Area {role === "customer" ? "penghuni" : "pengelola"}</h1>
      <nav className="tabs">
        {tabs.map((k) => (
          <Link
            aria-current={tab === k ? "page" : undefined}
            key={k}
            href={"/akun?tab=" + k}
          >
            {k}
          </Link>
        ))}
      </nav>
      <h2 className="capitalize">{tab}</h2>
      {["laporan", "pesanan", "penghuni"].includes(tab) && (
        <form className="filters">
          <input type="hidden" name="tab" value={tab} />
          {staff && (
            <Select
              label="Properti"
              name="pid"
              options={[
                ["", "Semua"],
                ...userProps.map(
                  (p) => [p.id, p.name] as [string | number, string | number],
                ),
              ]}
              value={q.pid}
            />
          )}
          <Field
            name="from"
            label="Dari tanggal"
            type="date"
            value={q.from}
            required={false}
          />
          <Field
            name="to"
            label="Sampai tanggal"
            type="date"
            value={q.to}
            required={false}
          />
          {tab === "laporan" ? (
            <Field
              name="date"
              label="Tanggal okupansi"
              type="date"
              value={date}
            />
          ) : (
            <>
              <Field
                name="code"
                label="Kode pesanan"
                required={false}
                value={q.code}
              />
              <Select
                name="status"
                label="Status"
                options={[
                  ["", "Semua"],
                  "Menunggu pembayaran",
                  "Menunggu verifikasi",
                  "Terkonfirmasi",
                  "Dihuni",
                  "Selesai",
                  "Dibatalkan",
                  "Kedaluwarsa",
                ]}
                value={q.status}
              />
            </>
          )}
          <button className="btn">Terapkan</button>
        </form>
      )}
      {tab === "laporan" && staff && (
        <>
          <div className="tiles">
            {[
              [
                "Okupansi",
                roomsList.length
                  ? ((100 * occupied.length) / roomsList.length).toLocaleString(
                      "id-ID",
                      { maximumFractionDigits: 1 },
                    ) +
                    "% (" +
                    occupied.length +
                    "/" +
                    roomsList.length +
                    ")"
                  : "Tidak tersedia",
              ],
              ["Pesanan", filtered.length],
              [
                "Penerimaan",
                money(totalReceived),
              ],
              ["Pengembalian ditransfer", money(returned)],
              ["Pengembalian tertunda", money(pendingRefund)],
              [
                "Penerimaan bersih",
                money(totalReceived - returned),
              ],
              [
                "Rata-rata / rentang bayar",
                avgPayment
                  ? `${money(avgPayment)} (${money(minPayment)} – ${money(maxPayment)})`
                  : "Belum ada transaksi",
              ],
            ].map(([l, v]) => (
              <article key={String(l)}>
                <small>{l}</small>
                <h3>{v}</h3>
              </article>
            ))}
          </div>
          <details>
            <summary>Pesanan menurut status</summary>
            {[...new Set(filtered.map((b) => String(b.status)))].map((s) => (
              <p key={s}>
                {statusLabel(s)} · {filtered.filter((b) => b.status === s).length}
              </p>
            ))}
            {filtered.map((b) => (
              <Booking key={b.id} b={b} staff={staff} />
            ))}
          </details>
          <details>
            <summary>Unit dalam perhitungan okupansi</summary>
            <p>
              Dihuni: {occupied.length} · Tersedia: {availableCount} · Dalam
              perbaikan: {repairRooms.length}
            </p>
            <p>
              {roomsList.map((r) => r.room_number).join(", ") ||
                "Belum ada unit."}
            </p>
          </details>
          <details>
            <summary>Transaksi penerimaan</summary>
            {paid.map((b) => (
              <Booking key={b.id} b={b} staff={staff} />
            ))}
            {!paid.length && <p>Belum ada pembayaran terverifikasi.</p>}
          </details>
          <details>
            <summary>Kontrak berakhir dalam periode</summary>
            {scoped
              .filter(
                (b) =>
                  b.status === "checkin" &&
                  String(b.end_date) >= from &&
                  String(b.end_date) <= to,
              )
              .map((b) => (
                <p key={b.id}>
                  {b.resident_name} · {b.room_number} · {b.end_date}
                </p>
              ))}
          </details>
        </>
      )}
      {(tab === "pesanan" || (tab === "penghuni" && staff)) && (
        <>
          {filtered
            .filter((b) => tab !== "penghuni" || b.status === "checkin")
            .map((b) => (
              <Booking key={b.id} b={b} staff={staff} />
            ))}
          {!filtered.some(
            (b) => tab !== "penghuni" || b.status === "checkin",
          ) && <p className="panel">Belum ada data yang sesuai.</p>}
        </>
      )}
      {tab === "properti" && staff && <Manage props={userProps} u={u} />}{" "}
      {tab === "notifikasi" && (
        <section className="panel">
          {notes.length ? (
            <>
              <Form op="seen" values={{ tab }} label="Tandai semua dibaca" />
              {notes.map((r) => (
                <p key={r.id}>
                  {r.is_read ? "Dibaca" : "Baru"} · {r.title} · {r.message}
                </p>
              ))}
            </>
          ) : (
            <p>Belum ada pemberitahuan.</p>
          )}
        </section>
      )}
      {tab === "profil" && (
        <div className="panel">
          <p>{u.email}</p>
          <Form op="profile" values={{ tab }} label="Simpan profil">
            <Field name="name" label="Nama" value={u.name} />
          </Form>
          {role === "customer" && (
            <details>
              <summary>Ajukan akses Pemilik properti</summary>
              {myOwnerApp?.status === "pending" ? (
                <p>
                  Pengajuan Pemilik untuk{" "}
                  <strong>{myOwnerApp.property_name}</strong> sedang menunggu
                  verifikasi Admin.
                </p>
              ) : (
                <>
                  {myOwnerApp?.status === "rejected" && (
                    <p className="err">
                      Pengajuan sebelumnya ditolak:{" "}
                      {myOwnerApp.review_note || "Periksa kelengkapan data."}
                    </p>
                  )}
                  <p>
                    Nomor identitas dienkripsi saat disimpan, disamarkan pada
                    tampilan peninjau, dan dihapus otomatis setelah pengajuan
                    diproses atau maksimal 30 hari.
                  </p>
                  <Form
                    op="apply_owner"
                    values={{ tab }}
                    label="Kirim pengajuan Pemilik"
                  >
                    <Field
                      name="full_name"
                      label="Nama lengkap sesuai identitas"
                      value={u.name}
                    />
                    <Field name="phone" label="Nomor WhatsApp aktif" />
                    <Field
                      name="id_number"
                      label="Nomor identitas (KTP / NIK)"
                    />
                    <Field name="property_name" label="Nama properti / kos" />
                    <Field
                      name="property_address"
                      label="Alamat lengkap properti"
                    />
                    <Field
                      name="notes"
                      label="Catatan verifikasi"
                      required={false}
                    />
                  </Form>
                </>
              )}
            </details>
          )}
          <Form op="logout" label="Keluar akun" />
        </div>
      )}
      {tab === "pengguna" && staff && (
        <>
          {ownerApps.map((oa) => (
            <details key={"app-" + oa.id}>
              <summary>
                Pengajuan Pemilik · {oa.full_name} ({oa.property_name}) ·{" "}
                {oa.status === "pending"
                  ? "Menunggu persetujuan"
                  : oa.status === "approved"
                    ? "Disetujui"
                    : "Ditolak"}
              </summary>
              <p>
                {oa.email} · WA {oa.phone} · Identitas{" "}
                {oa.id_number_masked || "••••••••"}{" "}
                {oa.id_number === "[DIHAPUS]" ? "(data penuh telah dihapus)" : ""}
              </p>
              <p>Alamat properti: {oa.property_address}</p>
              {oa.notes && <p>Catatan: {oa.notes}</p>}
              {oa.review_note && <p>Catatan peninjauan: {oa.review_note}</p>}
              {oa.status === "pending" && (
                <>
                  <Form
                    op="approve_owner"
                    values={{ aid: Number(oa.id), tab }}
                    label="Setujui menjadi Pemilik"
                  />
                  <Form
                    op="reject_owner"
                    values={{ aid: Number(oa.id), tab }}
                    label="Tolak pengajuan"
                  >
                    <Field name="reason" label="Alasan penolakan" />
                  </Form>
                </>
              )}
              {oa.id_number !== "[DIHAPUS]" && (
                <Form
                  op="purge_owner_id"
                  values={{ aid: Number(oa.id), tab }}
                  label="Hapus data identitas"
                />
              )}
            </details>
          ))}
          {allUsers.map((a) => (
            <details key={a.id}>
              <summary>
                {a.name} · {a.email} · {roleLabel(String(a.role))}
              </summary>
              <Form
                op="role"
                values={{ uid: Number(a.id), tab }}
                label="Ubah peran"
              >
                <Select
                  name="role"
                  label="Peran"
                  options={[
                    ["customer", "Customer"],
                    ["pemilik", "Pemilik"],
                    ["admin", "Admin"],
                  ]}
                  value={String(a.role)}
                />
              </Form>
            </details>
          ))}
        </>
      )}
    </div>
  );
}
