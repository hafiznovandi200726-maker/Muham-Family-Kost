import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync } from "node:fs";
import path from "node:path";
import {
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import {
  createClient,
  type Client,
  type InValue,
  type Transaction,
} from "@libsql/client";
import { cookies } from "next/headers";

export type Row = Record<string, string | number | null>;
export type RawRow = Record<string, unknown>;
export type SqlArg = string | number | Buffer | Uint8Array | null | undefined;

export function dataDir(): string {
  return path.resolve(process.env.MITRA_DATA_DIR || "./data");
}

export function proofsDir(): string {
  return path.join(dataDir(), "proofs");
}

declare global {
  var __muhamLibsqlClient: Client | undefined;
  var __muhamLibsqlKey: string | undefined;
  var __muhamInitPromise: Promise<void> | undefined;
  var __muhamInitKey: string | undefined;
}

const txStorage = new AsyncLocalStorage<Transaction>();

function connectionKey(): string {
  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
  return tursoUrl ? `remote:${tursoUrl}` : `local:${dataDir()}`;
}

export function getClient(): Client {
  const key = connectionKey();
  if (globalThis.__muhamLibsqlClient && globalThis.__muhamLibsqlKey === key) {
    return globalThis.__muhamLibsqlClient;
  }

  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
  const authToken = process.env.TURSO_AUTH_TOKEN?.trim();

  if (!tursoUrl) {
    mkdirSync(dataDir(), { recursive: true });
    mkdirSync(proofsDir(), { recursive: true });
  }

  const client = createClient({
    url: tursoUrl || `file:${path.join(dataDir(), "muham-kost.db")}`,
    ...(authToken ? { authToken } : {}),
  });

  globalThis.__muhamLibsqlClient = client;
  globalThis.__muhamLibsqlKey = key;
  return client;
}

function executor(): Client | Transaction {
  return txStorage.getStore() ?? getClient();
}

function normalizeArgs(args: SqlArg[]): InValue[] {
  return args.map((a) => {
    if (a === undefined || a === null) return null;
    if (Buffer.isBuffer(a)) return new Uint8Array(a);
    return a;
  });
}

function toPlainObject<T = Row>(
  columns: string[],
  row: ArrayLike<unknown>,
): T {
  const obj: Record<string, unknown> = {};
  for (let i = 0; i < columns.length; i++) {
    const val = row[i];
    obj[columns[i]] = typeof val === "bigint" ? Number(val) : val;
  }
  return obj as T;
}

async function ensureColumn(
  client: Client,
  table: string,
  column: string,
  definition: string,
) {
  const info = await client.execute(`PRAGMA table_info(${table})`);
  const cols = info.rows.map((r) => String(r[1] ?? ""));
  if (!cols.includes(column)) {
    await client.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export async function initDb(): Promise<void> {
  const key = connectionKey();
  if (globalThis.__muhamInitPromise && globalThis.__muhamInitKey === key) {
    return globalThis.__muhamInitPromise;
  }

  const promise = (async () => {
    const client = getClient();
    await client.executeMultiple(`
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('admin','pemilik','customer')) DEFAULT 'customer',
        recovery_code TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS attempts (
        key TEXT PRIMARY KEY,
        count INTEGER NOT NULL,
        since INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS properties (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL DEFAULT 0,
        name TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'Kos',
        address TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        contact_whatsapp TEXT NOT NULL DEFAULT '',
        bank_info TEXT NOT NULL DEFAULT '',
        facilities TEXT NOT NULL DEFAULT '',
        is_published INTEGER NOT NULL DEFAULT 0,
        reminder_days INTEGER NOT NULL DEFAULT 30,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS property_photos (
        property_id INTEGER PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
        content BLOB,
        mime TEXT NOT NULL,
        alt TEXT NOT NULL,
        url TEXT,
        public_id TEXT
      );

      CREATE TABLE IF NOT EXISTS room_types (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        size_info TEXT NOT NULL DEFAULT '',
        price INTEGER NOT NULL,
        billing_unit TEXT NOT NULL CHECK(billing_unit IN ('tahunan','bulanan','harian')) DEFAULT 'tahunan',
        UNIQUE(property_id, name)
      );

      CREATE TABLE IF NOT EXISTS rooms (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
        room_number TEXT NOT NULL,
        room_type TEXT NOT NULL,
        price INTEGER NOT NULL,
        billing_unit TEXT NOT NULL CHECK(billing_unit IN ('tahunan','bulanan','harian')) DEFAULT 'tahunan',
        status TEXT NOT NULL CHECK(status IN ('tersedia','dihuni','perbaikan')) DEFAULT 'tersedia',
        size_info TEXT NOT NULL DEFAULT '',
        UNIQUE(property_id, room_number)
      );

      CREATE TABLE IF NOT EXISTS room_maintenance (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS promos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
        room_type TEXT NOT NULL,
        kind TEXT NOT NULL CHECK(kind IN ('persen','rupiah')),
        value INTEGER NOT NULL,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS bookings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_code TEXT NOT NULL UNIQUE,
        customer_id INTEGER NOT NULL DEFAULT 0,
        room_id INTEGER NOT NULL REFERENCES rooms(id),
        resident_name TEXT NOT NULL DEFAULT '',
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        base_price INTEGER NOT NULL DEFAULT 0,
        discount_amount INTEGER NOT NULL DEFAULT 0,
        total_price INTEGER NOT NULL,
        rate_snapshot INTEGER NOT NULL DEFAULT 0,
        unit_snapshot TEXT NOT NULL DEFAULT 'tahunan',
        type_snapshot TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK(status IN ('menunggu_bayar','menunggu_verifikasi','lunas','checkin','checkout','batal','kedaluwarsa')),
        payment_deadline INTEGER NOT NULL DEFAULT 0,
        paid_date TEXT,
        rejection_reason TEXT,
        refund_amount INTEGER NOT NULL DEFAULT 0,
        refund_date TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS payment_proofs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
        file_path TEXT NOT NULL DEFAULT '',
        mime TEXT NOT NULL,
        uploaded_at TEXT NOT NULL,
        verified_by INTEGER,
        verified_at TEXT,
        url TEXT,
        public_id TEXT,
        content BLOB
      );

      CREATE TABLE IF NOT EXISTS guest_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
        guest_name TEXT NOT NULL,
        check_in_time TEXT NOT NULL,
        check_out_time TEXT
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0,
        tag TEXT UNIQUE,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS booking_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_id INTEGER REFERENCES bookings(id) ON DELETE CASCADE,
        event TEXT NOT NULL,
        actor_id INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
    `);

    await ensureColumn(client, "property_photos", "url", "TEXT");
    await ensureColumn(client, "property_photos", "public_id", "TEXT");
    await ensureColumn(client, "payment_proofs", "url", "TEXT");
    await ensureColumn(client, "payment_proofs", "public_id", "TEXT");
    await ensureColumn(client, "payment_proofs", "content", "BLOB");

    const seedTx = await client.transaction("write");
    try {
      const exists = await seedTx.execute("SELECT id FROM properties LIMIT 1");
      if (exists.rows.length === 0) {
        const now = new Date().toISOString();
        const propResult = await seedTx.execute({
          sql: `INSERT INTO properties(owner_id,name,kind,address,description,contact_whatsapp,bank_info,facilities,is_published,reminder_days,created_at)
                VALUES(0,?,?,?,?,?,?,?,?,30,?)`,
          args: [
            "Muham Family Kost",
            "Kos",
            "",
            "Hunian kosongan dengan fasilitas terawat dan biaya sewa yang jelas.",
            "",
            "",
            "Air, Kebersihan, Perbaikan kamar, Keamanan, CCTV",
            1,
            now,
          ],
        });
        const propId = Number(propResult.lastInsertRowid ?? 1);

        await seedTx.execute({
          sql: `INSERT INTO room_types(property_id,name,size_info,price,billing_unit) VALUES(?,?,?,?,?)`,
          args: [
            propId,
            "Kamar kosongan",
            "3 × 4 meter, di luar kamar mandi",
            6000000,
            "tahunan",
          ],
        });

        for (let i = 1; i <= 24; i++) {
          await seedTx.execute({
            sql: `INSERT INTO rooms(property_id,room_number,room_type,price,billing_unit,status,size_info)
                  VALUES(?,?,?,?,?,'tersedia',?)`,
            args: [
              propId,
              String(i).padStart(2, "0"),
              "Kamar kosongan",
              6000000,
              "tahunan",
              "3 × 4 meter, di luar kamar mandi",
            ],
          });
        }
      }
      await seedTx.commit();
    } catch (error) {
      await seedTx.rollback().catch(() => {});
      throw error;
    } finally {
      seedTx.close();
    }
  })().catch((error) => {
    globalThis.__muhamInitPromise = undefined;
    globalThis.__muhamInitKey = undefined;
    throw error;
  });

  globalThis.__muhamInitPromise = promise;
  globalThis.__muhamInitKey = key;
  return promise;
}

export async function all<T = Row>(
  sql: string,
  ...args: SqlArg[]
): Promise<T[]> {
  await initDb();
  const res = await executor().execute({ sql, args: normalizeArgs(args) });
  return res.rows.map((r) => toPlainObject<T>(res.columns, r));
}

export async function one<T = Row>(
  sql: string,
  ...args: SqlArg[]
): Promise<T | undefined> {
  await initDb();
  const res = await executor().execute({ sql, args: normalizeArgs(args) });
  if (res.rows.length === 0) return undefined;
  return toPlainObject<T>(res.columns, res.rows[0]);
}

export async function run(
  sql: string,
  ...args: SqlArg[]
): Promise<{ lastInsertRowid: number; rowsAffected: number }> {
  await initDb();
  const res = await executor().execute({ sql, args: normalizeArgs(args) });
  return {
    lastInsertRowid: Number(res.lastInsertRowid ?? 0),
    rowsAffected: res.rowsAffected,
  };
}

export async function tx<T>(fn: () => Promise<T>): Promise<T> {
  await initDb();
  const existing = txStorage.getStore();
  if (existing) return fn();

  const transaction = await getClient().transaction("write");
  try {
    const result = await txStorage.run(transaction, fn);
    await transaction.commit();
    return result;
  } catch (error) {
    await transaction.rollback().catch(() => {});
    throw error;
  } finally {
    transaction.close();
  }
}

export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");

export function hash(s: string) {
  const salt = randomBytes(16).toString("hex");
  return salt + "." + scryptSync(s, salt, 64).toString("hex");
}

export function matches(s: string, h: string) {
  const [salt, key] = h.split(".");
  if (!salt || !key) return false;
  return timingSafeEqual(scryptSync(s, salt, 64), Buffer.from(key, "hex"));
}

export const today = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });

export const jakartaNow = () =>
  new Date()
    .toLocaleString("sv-SE", { timeZone: "Asia/Jakarta" })
    .replace(" ", "T") + "+07:00";

export const money = (n: string | number | null | undefined) =>
  "Rp" + Number(n ?? 0).toLocaleString("id-ID");

export function unitLabel(unit: string): string {
  if (unit === "tahunan" || unit === "tahun") return "tahun";
  if (unit === "bulanan" || unit === "bulan") return "bulan";
  return "malam";
}

export function normalizeUnit(unit: string): "tahunan" | "bulanan" | "harian" {
  if (unit === "tahun" || unit === "tahunan") return "tahunan";
  if (unit === "bulan" || unit === "bulanan") return "bulanan";
  if (unit === "malam" || unit === "harian") return "harian";
  throw Error("Satuan sewa tidak valid.");
}

export function roleLabel(role: string): string {
  const r = role.toLowerCase();
  if (r === "admin") return "Admin";
  if (r === "pemilik") return "Pemilik";
  return "Customer";
}

export function statusLabel(status: string): string {
  switch (status) {
    case "menunggu_bayar":
      return "Menunggu pembayaran";
    case "menunggu_verifikasi":
      return "Menunggu verifikasi";
    case "lunas":
      return "Terkonfirmasi";
    case "checkin":
      return "Dihuni";
    case "checkout":
      return "Selesai";
    case "batal":
      return "Dibatalkan";
    case "kedaluwarsa":
      return "Kedaluwarsa";
    default:
      return status;
  }
}

export function statusFromLabel(label: string): string {
  switch (label) {
    case "Menunggu pembayaran":
      return "menunggu_bayar";
    case "Menunggu verifikasi":
      return "menunggu_verifikasi";
    case "Terkonfirmasi":
      return "lunas";
    case "Dihuni":
      return "checkin";
    case "Selesai":
      return "checkout";
    case "Dibatalkan":
      return "batal";
    case "Kedaluwarsa":
      return "kedaluwarsa";
    default:
      return label;
  }
}

export function period(start: string, len: number, unit: string) {
  const d = new Date(start + "T00:00:00Z");
  if (
    !Number.isInteger(len) ||
    len < 1 ||
    len > 365 ||
    !Number.isFinite(+d) ||
    d.toISOString().slice(0, 10) !== start
  )
    throw Error("Periksa tanggal dan durasi.");
  const m = d.getUTCMonth();
  const norm = normalizeUnit(unit);
  if (norm === "tahunan") {
    d.setUTCFullYear(d.getUTCFullYear() + len);
    if (d.getUTCMonth() !== m) d.setUTCDate(0);
  } else if (norm === "bulanan") {
    d.setUTCMonth(d.getUTCMonth() + len);
  } else {
    d.setUTCDate(d.getUTCDate() + len);
  }
  return d.toISOString().slice(0, 10);
}

export async function price(
  t: { property_id: number | string; name: string; price: number | string },
  len: number,
) {
  const base = Number(t.price) * len;
  const now = today();
  const activePromos = await all(
    "SELECT * FROM promos WHERE property_id=? AND room_type=? AND start_date<=? AND end_date>=?",
    Number(t.property_id),
    t.name,
    now,
    now,
  );
  const discount = Math.min(
    base,
    Math.max(
      0,
      ...activePromos.map((p) =>
        p.kind === "persen"
          ? Math.round((base * Number(p.value)) / 100)
          : Number(p.value),
      ),
    ),
  );
  return { base, discount, total: base - discount };
}

export async function available(
  propertyId: number,
  roomType: string,
  start: string,
  end: string,
) {
  return all(
    `SELECT * FROM rooms r
     WHERE r.property_id = ?
       AND r.room_type = ?
       AND r.status != 'perbaikan'
       AND NOT EXISTS (
         SELECT 1 FROM room_maintenance m
         WHERE m.room_id = r.id AND m.start_date < ? AND m.end_date > ?
       )
       AND NOT EXISTS (
         SELECT 1 FROM bookings b
         WHERE b.room_id = r.id
           AND b.status IN ('menunggu_bayar','menunggu_verifikasi','lunas','checkin')
           AND (b.status != 'menunggu_bayar' OR b.payment_deadline > ?)
           AND b.start_date < ? AND b.end_date > ?
       )
     ORDER BY r.room_number`,
    propertyId,
    roomType,
    end,
    start,
    Date.now(),
    end,
    start,
  );
}

export async function user() {
  const token = (await cookies()).get("mitra")?.value;
  if (!token) return undefined;
  return one(
    "SELECT u.id,u.name,u.email,u.role FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires>?",
    digest(token),
    Date.now(),
  );
}

export function manages(u: Row | undefined, p: Row | undefined) {
  if (!p || !u) return false;
  const role = String(u.role).toLowerCase();
  return (
    role === "admin" ||
    (role === "pemilik" && Number(u.id) === Number(p.owner_id))
  );
}

export async function event(
  b: { id: number; booking_code: string; customer_id: number; room_id: number },
  title: string,
  msg: string,
  actorId: number,
) {
  const now = jakartaNow();
  await run(
    "INSERT INTO booking_history(booking_id,event,actor_id,created_at) VALUES(?,?,?,?)",
    b.id,
    msg,
    actorId,
    now,
  );
  const recipients = await all(
    `SELECT DISTINCT u.id FROM users u
     JOIN rooms r ON r.id = ?
     JOIN properties p ON p.id = r.property_id
     WHERE u.role = 'admin' OR u.id = p.owner_id OR u.id = ?`,
    b.room_id,
    b.customer_id,
  );
  for (const u of recipients) {
    await run(
      "INSERT INTO notifications(user_id,title,message,created_at) VALUES(?,?,?,?)",
      u.id,
      title,
      b.booking_code + " · " + msg,
      now,
    );
  }
}

export async function refresh() {
  await tx(async () => {
    const nowMs = Date.now();
    const nowDate = today();
    const nowIso = jakartaNow();

    const expired = await all(
      "SELECT * FROM bookings WHERE status='menunggu_bayar' AND payment_deadline<=?",
      nowMs,
    );
    for (const b of expired) {
      await run("UPDATE bookings SET status='kedaluwarsa' WHERE id=?", b.id);
      await event(
        {
          id: Number(b.id),
          booking_code: String(b.booking_code),
          customer_id: Number(b.customer_id),
          room_id: Number(b.room_id),
        },
        "Pesanan kedaluwarsa",
        "Kedaluwarsa",
        0,
      );
    }

    const reminders = await all(
      `SELECT b.*, p.owner_id
       FROM bookings b
       JOIN rooms r ON r.id = b.room_id
       JOIN properties p ON p.id = r.property_id
       WHERE (b.status = 'checkin' AND b.end_date BETWEEN ? AND date(?, '+' || p.reminder_days || ' days'))
          OR (b.status = 'menunggu_bayar' AND b.payment_deadline > ? AND b.payment_deadline < ?)`,
      nowDate,
      nowDate,
      nowMs,
      nowMs + 6 * 3600000,
    );

    for (const b of reminders) {
      for (const uid of [Number(b.customer_id), Number(b.owner_id)]) {
        if (!uid) continue;
        const isStay = b.status === "checkin";
        await run(
          "INSERT OR IGNORE INTO notifications(user_id,title,message,tag,created_at) VALUES(?,?,?,?,?)",
          uid,
          isStay ? "Pengingat akhir sewa" : "Pengingat tenggat bayar",
          String(b.booking_code) +
            (isStay
              ? " · Sewa berakhir " + String(b.end_date)
              : " · Tenggat pembayaran mendekat"),
          [uid, b.booking_code, b.status, b.payment_deadline].join("-"),
          nowIso,
        );
      }
    }
  });
}
