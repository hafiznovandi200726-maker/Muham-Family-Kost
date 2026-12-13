"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <section className="wrap section">
      <h1>Halaman belum dapat dimuat</h1>
      <p>Coba lagi untuk mengambil data terbaru.</p>
      <button className="btn" onClick={reset}>
        Coba lagi
      </button>
    </section>
  );
}
