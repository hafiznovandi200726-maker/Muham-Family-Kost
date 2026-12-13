import { DatabaseSync } from "node:sqlite";
import { randomBytes, scryptSync, createHash } from "node:crypto";
const db = new DatabaseSync(
  (process.env.MITRA_DATA_DIR || "data") + "/mitra.sqlite",
);
const email = process.env.ADMIN_EMAIL?.toLowerCase();
const pass = process.env.ADMIN_PASSWORD;
if (!email || !pass || pass.length < 12)
  throw Error(
    "Isi ADMIN_EMAIL dan ADMIN_PASSWORD (minimal 12 karakter). Jalankan aplikasi terlebih dahulu.",
  );
const salt = randomBytes(16).toString("hex");
const code = randomBytes(16).toString("hex");
db.prepare(
  "INSERT INTO users(name,email,hash,role,recovery) VALUES(?,?,?,?,?)",
).run(
  "Administrator",
  email,
  salt + "." + scryptSync(pass, salt, 64).toString("hex"),
  "Admin",
  createHash("sha256").update(code).digest("hex"),
);
console.log("Simpan kode pemulihan secara privat:", code);
