export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    const { refresh } = await import("./lib/db");
    const timer = setInterval(() => {
      try {
        refresh();
      } catch (error) {
        console.error("Pembaruan tenggat gagal", error);
      }
    }, 60000);
    timer.unref();
  }
}
