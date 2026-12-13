import "@fontsource-variable/dm-sans";
import "./globals.css";
import type { Metadata } from "next";
import { Header, Footer } from "@/components/frame";
import Chat from "@/components/chat";
import { user } from "@/lib/db";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: {
    default: "Muham Family Kost — Kamar & hunian",
    template: "%s | Muham Family Kost",
  },
  description:
    "Jelajahi kamar Muham Family Kost, periksa fasilitas dan pesan hunian secara online.",
  openGraph: {
    title: "Muham Family Kost",
    description: "Temukan kamar dan kelola masa tinggal Anda.",
    locale: "id_ID",
    type: "website",
  },
};
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const u = await user();
  return (
    <html lang="id">
      <body>
        <a className="skip" href="#utama">
          Lewati navigasi
        </a>
        <Header name={String(u?.name || "")} />
        <main id="utama">{children}</main>
        <Footer />
        <Chat />
      </body>
    </html>
  );
}
