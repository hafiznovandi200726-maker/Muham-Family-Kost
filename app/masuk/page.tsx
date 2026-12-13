import Form from "@/components/form";
import Link from "next/link";
export const metadata = { title: "Akses akun" };
export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; next?: string }>;
}) {
  const { mode, next } = await searchParams;
  const reg = mode === "daftar",
    rec = mode === "pulihkan",
    title = reg ? "Buat akun" : rec ? "Pulihkan akun" : "Masuk akun";
  return (
    <div className="wrap section">
      <section className="panel login">
        <div className="kicker">MUHAM FAMILY KOST</div>
        <h1>{title}</h1>
        <Form
          op={reg ? "register" : rec ? "recover" : "login"}
          label={title}
          values={{ next: next || "" }}
        >
          {reg && (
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
              minLength={reg || rec ? 10 : 1}
              autoComplete={reg || rec ? "new-password" : "current-password"}
              required
            />
          </label>
        </Form>
        <div className="links">
          {[
            ["", "Masuk"],
            ["daftar", "Daftar Customer"],
            ["pulihkan", "Pulihkan akses"],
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
