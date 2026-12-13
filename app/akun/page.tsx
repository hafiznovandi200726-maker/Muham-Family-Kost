import { redirect } from "next/navigation";
import Link from "next/link";
import Form from "@/components/form";
import { Field, Select, Manage, Booking } from "@/components/manage";
import { all, user, refresh, today, money } from "@/lib/db";
export const metadata = { title: "Area akun", robots: { index: false } };
export default async function Account({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const u = await user();
  if (!u) redirect("/masuk");
  refresh();
  const q = await searchParams,
    staff = u.role !== "Customer",
    tab = q.tab || (staff ? "laporan" : "pesanan");
  const tabs = [
    ...(staff ? ["laporan", "properti", "penghuni"] : []),
    "pesanan",
    "notifikasi",
    "profil",
    ...(u.role === "Admin" ? ["pengguna"] : []),
  ];
  const props = all("SELECT * FROM props").filter(
    (p) => u.role === "Admin" || p.owner === u.id,
  );
  const bookings = all(
    `SELECT b.id,b.uid,b.rid,b.start,b.end,b.base,b.discount,b.total,b.status,b.deadline,b.created,b.paid,b.refund,b.mime,b.resident,p.contact,p.name property,p.id pid,p.owner,r.num FROM bookings b JOIN rooms r ON r.id=b.rid JOIN props p ON p.id=r.pid WHERE (?='Admin' OR (?='Pemilik' AND p.owner=?) OR (?='Customer' AND b.uid=?)) ORDER BY b.rowid DESC`,
    u.role,
    u.role,
    u.id,
    u.role,
    u.id,
  );
  const scoped = bookings.filter((b) => !q.pid || String(b.pid) === q.pid);
  const from = q.from || "0000-00-00",
    to = q.to || "9999-99-99";
  const filtered = scoped.filter(
    (b) =>
      b.created >= from &&
      b.created <= to &&
      (!q.status || b.status === q.status) &&
      (!q.code || String(b.id).includes(q.code)),
  );
  const paid = scoped.filter((b) => b.paid && b.paid >= from && b.paid <= to);
  const date = q.date || today();
  const refunds = all(
    "SELECT * FROM refunds WHERE at>=? AND at<=?",
    from,
    to,
  ).filter((r) => scoped.some((b) => b.id === r.bid));
  const returned = refunds.reduce((s, r) => s + Number(r.value), 0);
  const rooms = all(
    "SELECT * FROM rooms r WHERE NOT EXISTS(SELECT 1 FROM maintenance m WHERE m.rid=r.id AND m.start<=? AND m.end>?)",
    date,
    date,
  ).filter(
    (r) =>
      props.some((p) => r.pid === p.id) &&
      (!q.pid || String(r.pid) === q.pid) &&
      !r.repair,
  );
  const stays = all(
    "SELECT * FROM stays WHERE arrival<=? AND (departure IS NULL OR departure>?)",
    date,
    date,
  );
  const occupied = scoped.filter(
    (b) =>
      stays.some((s) => s.bid === b.id) &&
      rooms.some((r) => r.id === b.rid) &&
      b.end > date,
  );
  const notes = all("SELECT * FROM notices WHERE uid=? ORDER BY id DESC", u.id);
  return (
    <div className="wrap section">
      <div className="kicker">{u.role}</div>
      <h1>Area {u.role === "Customer" ? "penghuni" : "pengelola"}</h1>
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
                ...props.map(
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
                rooms.length
                  ? ((100 * occupied.length) / rooms.length).toLocaleString(
                      "id-ID",
                      { maximumFractionDigits: 1 },
                    ) +
                    "% (" +
                    occupied.length +
                    "/" +
                    rooms.length +
                    ")"
                  : "Tidak tersedia",
              ],
              ["Pesanan", filtered.length],
              [
                "Penerimaan",
                money(paid.reduce((s, b) => s + Number(b.total), 0)),
              ],
              ["Pengembalian", money(returned)],
              [
                "Penerimaan bersih",
                money(paid.reduce((s, b) => s + Number(b.total), 0) - returned),
              ],
            ].map(([l, v]) => (
              <article key={l}>
                <small>{l}</small>
                <h3>{v}</h3>
              </article>
            ))}
          </div>
          <details>
            <summary>Pesanan menurut status</summary>
            {[...new Set(filtered.map((b) => b.status))].map((s) => (
              <p key={s}>
                {s} · {filtered.filter((b) => b.status === s).length}
              </p>
            ))}
            {filtered.map((b) => (
              <Booking key={b.id} b={b} staff={staff} />
            ))}
          </details>
          <details>
            <summary>Unit dalam perhitungan okupansi</summary>
            <p>{rooms.map((r) => r.num).join(", ") || "Belum ada unit."}</p>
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
                (b) => b.status === "Dihuni" && b.end >= from && b.end <= to,
              )
              .map((b) => (
                <p key={b.id}>
                  {b.resident} · {b.num} · {b.end}
                </p>
              ))}
          </details>
        </>
      )}
      {(tab === "pesanan" || (tab === "penghuni" && staff)) && (
        <>
          {filtered
            .filter((b) => tab !== "penghuni" || b.status === "Dihuni")
            .map((b) => (
              <Booking key={b.id} b={b} staff={staff} />
            ))}
          {!filtered.some(
            (b) => tab !== "penghuni" || b.status === "Dihuni",
          ) && <p className="panel">Belum ada data yang sesuai.</p>}
        </>
      )}
      {tab === "properti" && staff && <Manage props={props} u={u} />}{" "}
      {tab === "notifikasi" && (
        <section className="panel">
          {notes.length ? (
            <>
              <Form op="seen" values={{ tab }} label="Tandai semua dibaca" />
              {notes.map((r) => (
                <p key={r.id}>
                  {r.seen ? "Dibaca" : "Baru"} · {r.message}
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
          <Form op="logout" label="Keluar akun" />
        </div>
      )}
      {tab === "pengguna" &&
        u.role === "Admin" &&
        all("SELECT id,name,email,role FROM users").map((a) => (
          <details key={a.id}>
            <summary>
              {a.name} · {a.email} · {a.role}
            </summary>
            <Form op="role" values={{ uid: a.id, tab }} label="Ubah peran">
              <Select
                name="role"
                label="Peran"
                options={["Customer", "Pemilik", "Admin"]}
                value={a.role}
              />
            </Form>
          </details>
        ))}
    </div>
  );
}
