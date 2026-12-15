import Form from "@/components/form";
import { initDb, one } from "@/lib/db";
import Link from "next/link";

export const dynamic = "force-dynamic";
export const metadata = { title: "Akses akun" };

export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; next?: string }>;
}) {
  await initDb();
  const [{ mode, next }, existingAdmin] = await Promise.all([
    searchParams,
    one("SELECT id FROM users WHERE role='admin' LIMIT 1"),
  ]);
  const hasAdmin = Boolean(existingAdmin);
  const reg = mode === "daftar",
    rec = mode === "pulihkan",
    adminSetup = mode === "admin" && !hasAdmin,
    op = adminSetup
      ? "claim_admin"
      : reg
        ? "register"
        : rec
          ? "recover"
          : "login",
    title = adminSetup
      ? "Buat Admin pertama"
      : reg
        ? "Buat akun"
        : rec
          ? "Pulihkan akun"
          : "Masuk akun";

  return (
    <div className="wrap section">
      <section className="panel login">
        <div className="kicker">MUHAM FAMILY KOST</div>
        <h1>{title}</h1>
        {adminSetup && (
          <p>
            Belum ada akun Admin terdaftar. Buat akun Admin pertama di sini
            (formulir ini otomatis terkunci setelah Admin dibuat).
          </p>
        )}
        <Form
          op={op}
          label={adminSetup ? "Buat akun Admin" : title}
          values={{ next: next || "" }}
        >
          {(reg || adminSetup) && (
            <label>
              Nama lengkap
              <input name="name" autoComplete="name" required />
            </label>
          )}
          <label>
            Email
            <input type="email" name="email" autoComplete="email" required />
          </label>
          {rec && (
            <label>
              Kode pemulihan
              <input name="code" required />
            </label>
          )}
          <label>
            {rec ? "Kata sandi baru" : "Kata sandi"}
            <input
              type="password"
              name="password"
              minLength={adminSetup ? 12 : reg || rec ? 10 : 1}
              autoComplete={
                reg || rec || adminSetup ? "new-password" : "current-password"
              }
              required
            />
          </label>
        </Form>
        <div className="links">
          {[
            ["", "Masuk"],
            ["daftar", "Daftar Customer"],
            ["pulihkan", "Pulihkan akses"],
            ...(!hasAdmin ? [["admin", "Siapkan Admin pertama"]] : []),
          ].map(([m, l]) => (
            <Link
              key={l}
              href={
                "/masuk?mode=" + m + "&next=" + encodeURIComponent(next || "")
              }
            >
              {l}
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
