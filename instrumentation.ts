export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    const { initDb, refresh } = await import("./lib/db");
    await initDb();
    const timer = setInterval(() => {
      void refresh().catch((error) => {
        console.error("Pembaruan tenggat gagal", error);
      });
    }, 60000);
    timer.unref();
  }
}
