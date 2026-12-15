export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    const { initDb, refresh } = await import("./lib/db");
    void initDb().catch((error) => {
      console.error("Inisialisasi basis data awal gagal:", error);
    });
    if (!process.env.VERCEL) {
      const timer = setInterval(() => {
        void refresh().catch((error) => {
          console.error("Pembaruan tenggat gagal", error);
        });
      }, 60000);
      timer.unref();
    }
  }
}
