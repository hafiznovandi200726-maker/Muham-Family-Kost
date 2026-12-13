import { createClient } from "@libsql/client";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { createHash, randomBytes, scryptSync } from "node:crypto";

async function main() {
  const email = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const pass = process.env.ADMIN_PASSWORD || "";

  if (!/^\S+@\S+\.\S+$/.test(email) || pass.length < 12) {
    console.error(
      "Isi ADMIN_EMAIL dan ADMIN_PASSWORD (minimal 12 karakter) pada environment variable.",
    );
    process.exit(1);
  }

  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
  const authToken = process.env.TURSO_AUTH_TOKEN?.trim();
  const dataDir = path.resolve(process.env.MITRA_DATA_DIR || "./data");

  if (!tursoUrl) {
    mkdirSync(dataDir, { recursive: true });
    mkdirSync(path.join(dataDir, "proofs"), { recursive: true });
  }

  const db = createClient({
    url: tursoUrl || `file:${path.join(dataDir, "muham-kost.db")}`,
    ...(authToken ? { authToken } : {}),
  });

  try {
    await db.execute(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('admin','pemilik','customer')) DEFAULT 'customer',
        recovery_code TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `);

    const salt = randomBytes(16).toString("hex");
    const passwordHash =
      salt + "." + scryptSync(pass, salt, 64).toString("hex");
    const recoveryCode = randomBytes(16).toString("hex");
    const recoveryDigest = createHash("sha256")
      .update(recoveryCode)
      .digest("hex");
    const now =
      new Date()
        .toLocaleString("sv-SE", { timeZone: "Asia/Jakarta" })
        .replace(" ", "T") + "+07:00";

    const existing = await db.execute({
      sql: "SELECT id FROM users WHERE email = ?",
      args: [email],
    });

    if (existing.rows.length > 0) {
      console.error("Email admin sudah terdaftar.");
      process.exit(1);
    }

    await db.execute({
      sql: "INSERT INTO users(name,email,password_hash,role,recovery_code,created_at) VALUES(?,?,?,'admin',?,?)",
      args: ["Admin", email, passwordHash, recoveryDigest, now],
    });

    console.log("Akun admin dibuat untuk:", email);
    console.log("Simpan kode pemulihan di tempat aman:", recoveryCode);
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
