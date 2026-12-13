import Link from "next/link";
import { House, ArrowUpRight, UserRound } from "lucide-react";
export function Brand() {
  return (
    <Link href="/" className="brand">
      <span className="mark">
        <House size={22} strokeWidth={2.3} />
      </span>
      Muham Family Kost
    </Link>
  );
}
export function Header({ name }: { name: string }) {
  return (
    <header>
      <div className="wrap nav">
        <Brand />
        <nav aria-label="Navigasi utama">
          <Link href="/">Beranda</Link>
          <Link href="/kamar">Katalog Kamar</Link>
          <Link href="/#fasilitas">Fasilitas</Link>
          <Link href="/#panduan">Panduan</Link>
        </nav>
        <Link className="btn small" href={name ? "/akun" : "/masuk"}>
          <UserRound size={16} />
          {name ? "Akun saya" : "Masuk akun"}
        </Link>
      </div>
    </header>
  );
}
export function Footer() {
  return (
    <footer>
      <div className="wrap foot">
        <Brand />
        <Link href="/kamar">
          Katalog kamar <ArrowUpRight size={15} />
        </Link>
        <Link href="/akun">Area akun</Link>
      </div>
    </footer>
  );
}
