import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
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
  var __muhamEncKey: Buffer | undefined;
}

function getEncryptionKey(): Buffer {
  const envKey = process.env.DATA_ENCRYPTION_KEY?.trim();
  if (envKey) {
    return createHash("sha256").update(envKey).digest();
  }
  if (globalThis.__muhamEncKey) {
    return globalThis.__muhamEncKey;
  }
  if (!process.env.TURSO_DATABASE_URL?.trim()) {
    mkdirSync(dataDir(), { recursive: true });
    const keyPath = path.join(dataDir(), ".enc-key");
    if (existsSync(keyPath)) {
      const hex = readFileSync(keyPath, "utf8").trim();
      if (hex.length === 64) {
        globalThis.__muhamEncKey = Buffer.from(hex, "hex");
        return globalThis.__muhamEncKey;
      }
    }
    const generated = randomBytes(32);
    writeFileSync(keyPath, generated.toString("hex"), { mode: 0o600 });
    globalThis.__muhamEncKey = generated;
    return generated;
  }
  globalThis.__muhamEncKey = randomBytes(32);
  return globalThis.__muhamEncKey;
}

export function maskIdNumber(raw: string): string {
  const clean = raw.replace(/\s+/g, "");
  if (clean.length <= 6) {
    return clean.length <= 2 ? "••••" : "••••" + clean.slice(-2);
  }
  return (
    clean.slice(0, 4) +
    "•".repeat(Math.max(4, clean.length - 8)) +
    clean.slice(-4)
  );
}

export function encryptSensitive(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(plain, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSensitive(value: string): string | null {
  if (!value.startsWith("enc:v1:")) return value;
  const parts = value.split(":");
  if (parts.length !== 5) return null;
  try {
    const [, , ivHex, tagHex, dataHex] = parts;
    const decipher = createDecipheriv(
      "aes-256-gcm",
      getEncryptionKey(),
      Buffer.from(ivHex, "hex"),
    );
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, "hex")),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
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

export async function initDb(): Promise<void> {
  const key = connectionKey();
  if (globalThis.__muhamInitPromise && globalThis.__muhamInitKey === key) {
    return globalThis.__muhamInitPromise;
  }

  const promise = (async () => {
    const client = getClient();
    if (!process.env.TURSO_DATABASE_URL?.trim()) {
      await client.execute("PRAGMA busy_timeout = 5000");
    }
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
        owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'Kos',
        segment TEXT NOT NULL DEFAULT 'Kos Putra',
        address TEXT NOT NULL DEFAULT '',
        maps_url TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        contact_whatsapp TEXT NOT NULL DEFAULT '',
        bank_info TEXT NOT NULL DEFAULT '',
        payment_terms TEXT NOT NULL DEFAULT 'Wajib pembayaran penuh 100% sebelum batas waktu pembayaran.',
        facilities TEXT NOT NULL DEFAULT '',
        is_published INTEGER NOT NULL DEFAULT 0,
        reminder_days INTEGER NOT NULL DEFAULT 30,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS owner_applications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        full_name TEXT NOT NULL,
        phone TEXT NOT NULL,
        id_number TEXT NOT NULL,
        id_number_masked TEXT NOT NULL DEFAULT '',
        property_name TEXT NOT NULL,
        property_address TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')) DEFAULT 'pending',
        reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at TEXT,
        review_note TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS property_photos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
        category TEXT NOT NULL DEFAULT 'kamar',
        content BLOB,
        mime TEXT NOT NULL,
        alt TEXT NOT NULL,
        url TEXT,
        public_id TEXT,
        created_at TEXT NOT NULL DEFAULT ''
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
        customer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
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
        verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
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
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0,
        tag TEXT UNIQUE,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_id INTEGER NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
        amount INTEGER NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('pending','submitted','verified','rejected','cancelled','refund_pending','refunded','expired')) DEFAULT 'pending',
        paid_date TEXT,
        verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        verified_at TEXT,
        refund_approved INTEGER NOT NULL DEFAULT 0,
        refund_amount INTEGER NOT NULL DEFAULT 0,
        refund_status TEXT NOT NULL CHECK(refund_status IN ('none','pending_transfer','completed')) DEFAULT 'none',
        refund_date TEXT,
        refund_processed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS stays (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_id INTEGER NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
        room_id INTEGER NOT NULL REFERENCES rooms(id),
        resident_name TEXT NOT NULL,
        check_in_date TEXT NOT NULL,
        planned_end_date TEXT NOT NULL,
        check_out_date TEXT,
        status TEXT NOT NULL CHECK(status IN ('active','completed')) DEFAULT 'active',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS booking_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_id INTEGER REFERENCES bookings(id) ON DELETE CASCADE,
        event TEXT NOT NULL,
        actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL
      );
    `);

    const [
      propInfo,
      ownerAppInfo,
      photoInfo,
      proofInfo,
      paySchemaRes,
    ] = await Promise.all([
      client.execute("PRAGMA table_info(properties)"),
      client.execute("PRAGMA table_info(owner_applications)"),
      client.execute("PRAGMA table_info(property_photos)"),
      client.execute("PRAGMA table_info(payment_proofs)"),
      client.execute(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='payments'",
      ),
    ]);

    const addMissing = async (
      table: string,
      existingCols: string[],
      cols: [string, string][],
    ) => {
      for (const [col, def] of cols) {
        if (!existingCols.includes(col)) {
          await client.execute(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
        }
      }
    };

    const propCols = propInfo.rows.map((r) => String(r[1] ?? ""));
    const ownerAppCols = ownerAppInfo.rows.map((r) => String(r[1] ?? ""));
    const photoCols = photoInfo.rows.map((r) => String(r[1] ?? ""));
    const proofCols = proofInfo.rows.map((r) => String(r[1] ?? ""));

    await addMissing("properties", propCols, [
      ["segment", "TEXT NOT NULL DEFAULT 'Kos Putra'"],
      ["maps_url", "TEXT NOT NULL DEFAULT ''"],
      [
        "payment_terms",
        "TEXT NOT NULL DEFAULT 'Wajib pembayaran penuh 100% sebelum batas waktu pembayaran.'",
      ],
    ]);
    await addMissing("owner_applications", ownerAppCols, [
      ["id_number_masked", "TEXT NOT NULL DEFAULT ''"],
    ]);
    await addMissing("payment_proofs", proofCols, [
      ["url", "TEXT"],
      ["public_id", "TEXT"],
      ["content", "BLOB"],
    ]);

    if (!photoCols.includes("id")) {
      await client.executeMultiple(`
        CREATE TABLE property_photos_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
          category TEXT NOT NULL DEFAULT 'kamar',
          content BLOB,
          mime TEXT NOT NULL,
          alt TEXT NOT NULL,
          url TEXT,
          public_id TEXT,
          created_at TEXT NOT NULL DEFAULT ''
        );
        INSERT INTO property_photos_new(property_id,category,content,mime,alt,url,public_id,created_at)
        SELECT property_id, 'kamar', content, mime, alt, url, public_id, '' FROM property_photos;
        DROP TABLE property_photos;
        ALTER TABLE property_photos_new RENAME TO property_photos;
      `);
    } else {
      await addMissing("property_photos", photoCols, [
        ["url", "TEXT"],
        ["public_id", "TEXT"],
        ["category", "TEXT NOT NULL DEFAULT 'kamar'"],
        ["created_at", "TEXT NOT NULL DEFAULT ''"],
      ]);
    }

    const paySql = String(paySchemaRes.rows[0]?.[0] ?? "");
    if (
      !paySql.includes("'cancelled'") ||
      !paySql.includes("'refund_pending'") ||
      !paySql.includes("refund_approved") ||
      !paySql.includes("UNIQUE")
    ) {
      await client.executeMultiple(`
        CREATE TABLE payments_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          booking_id INTEGER NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
          amount INTEGER NOT NULL,
          status TEXT NOT NULL CHECK(status IN ('pending','submitted','verified','rejected','cancelled','refund_pending','refunded','expired')) DEFAULT 'pending',
          paid_date TEXT,
          verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          verified_at TEXT,
          refund_approved INTEGER NOT NULL DEFAULT 0,
          refund_amount INTEGER NOT NULL DEFAULT 0,
          refund_status TEXT NOT NULL CHECK(refund_status IN ('none','pending_transfer','completed')) DEFAULT 'none',
          refund_date TEXT,
          refund_processed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );
        INSERT INTO payments_new(
          booking_id,amount,status,paid_date,verified_by,verified_at,
          refund_approved,refund_amount,refund_status,refund_date,refund_processed_by,notes,created_at
        )
        SELECT
          p.booking_id,
          p.amount,
          CASE
            WHEN b.status = 'batal' AND p.refund_date IS NOT NULL THEN 'refunded'
            WHEN b.status = 'batal' AND b.paid_date IS NOT NULL AND p.refund_amount > 0 THEN 'refund_pending'
            WHEN b.status = 'batal' THEN 'cancelled'
            ELSE p.status
          END,
          p.paid_date,
          p.verified_by,
          p.verified_at,
          CASE WHEN p.refund_amount > 0 THEN 1 ELSE 0 END,
          p.refund_amount,
          CASE
            WHEN p.refund_date IS NOT NULL AND p.refund_amount > 0 THEN 'completed'
            WHEN b.status = 'batal' AND p.refund_amount > 0 THEN 'pending_transfer'
            ELSE 'none'
          END,
          p.refund_date,
          NULL,
          p.notes,
          p.created_at
        FROM payments p
        LEFT JOIN bookings b ON b.id = p.booking_id
        WHERE p.id IN (SELECT MAX(id) FROM payments GROUP BY booking_id);
        DROP TABLE payments;
        ALTER TABLE payments_new RENAME TO payments;
      `);
    }

    const plainOwnerApps = await client.execute(
      "SELECT id, id_number, id_number_masked, status FROM owner_applications WHERE id_number != '[DIHAPUS]' AND (id_number NOT LIKE 'enc:v1:%' OR id_number_masked = '')",
    );
    for (const row of plainOwnerApps.rows) {
      const appId = Number(row[0]);
      const rawId = String(row[1] ?? "");
      const existingMask = String(row[2] ?? "");
      const appStatus = String(row[3] ?? "pending");
      const masked = existingMask || maskIdNumber(rawId);
      const nextStored =
        appStatus === "pending"
          ? rawId.startsWith("enc:v1:")
            ? rawId
            : encryptSensitive(rawId)
          : "[DIHAPUS]";
      await client.execute({
        sql: "UPDATE owner_applications SET id_number=?, id_number_masked=? WHERE id=?",
        args: [nextStored, masked, appId],
      });
    }

    await client.executeMultiple(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_booking_id ON payments(booking_id);
      CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status);
      CREATE INDEX IF NOT EXISTS idx_bookings_room_status_dates ON bookings(room_id, status, start_date, end_date);
      CREATE INDEX IF NOT EXISTS idx_bookings_customer_id ON bookings(customer_id);
      CREATE INDEX IF NOT EXISTS idx_bookings_status_deadline ON bookings(status, payment_deadline);
      CREATE INDEX IF NOT EXISTS idx_rooms_property_type ON rooms(property_id, room_type, status);
      CREATE INDEX IF NOT EXISTS idx_room_maintenance_room_dates ON room_maintenance(room_id, start_date, end_date);
      CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id, id DESC);
      CREATE INDEX IF NOT EXISTS idx_property_photos_prop ON property_photos(property_id, category);

      INSERT INTO payments(
        booking_id,amount,status,paid_date,refund_approved,refund_amount,refund_status,refund_date,notes,created_at
      )
      SELECT
        b.id,
        b.total_price,
        CASE
          WHEN b.status = 'batal' AND b.refund_date IS NOT NULL THEN 'refunded'
          WHEN b.status = 'batal' AND b.paid_date IS NOT NULL AND b.refund_amount > 0 THEN 'refund_pending'
          WHEN b.status = 'batal' THEN 'cancelled'
          WHEN b.status IN ('lunas','checkin','checkout') OR b.paid_date IS NOT NULL THEN 'verified'
          WHEN b.status = 'menunggu_verifikasi' THEN 'submitted'
          WHEN b.status = 'kedaluwarsa' THEN 'expired'
          ELSE 'pending'
        END,
        b.paid_date,
        CASE WHEN b.refund_amount > 0 THEN 1 ELSE 0 END,
        b.refund_amount,
        CASE
          WHEN b.refund_date IS NOT NULL AND b.refund_amount > 0 THEN 'completed'
          WHEN b.status = 'batal' AND b.refund_amount > 0 THEN 'pending_transfer'
          ELSE 'none'
        END,
        b.refund_date,
        COALESCE(b.rejection_reason, ''),
        b.created_at
      FROM bookings b
      WHERE NOT EXISTS (SELECT 1 FROM payments p WHERE p.booking_id = b.id);

      UPDATE payments
      SET status = CASE
            WHEN refund_date IS NOT NULL AND refund_amount > 0 THEN 'refunded'
            WHEN refund_approved = 1 AND refund_amount > 0 THEN 'refund_pending'
            ELSE 'cancelled'
          END
      WHERE booking_id IN (SELECT id FROM bookings WHERE status = 'batal')
        AND status IN ('pending','submitted','rejected');

      INSERT INTO stays(booking_id,room_id,resident_name,check_in_date,planned_end_date,check_out_date,status,created_at)
      SELECT
        b.id,
        b.room_id,
        b.resident_name,
        b.start_date,
        b.end_date,
        CASE WHEN b.status = 'checkout' THEN b.end_date ELSE NULL END,
        CASE WHEN b.status = 'checkout' THEN 'completed' ELSE 'active' END,
        b.created_at
      FROM bookings b
      WHERE b.status IN ('checkin','checkout')
        AND NOT EXISTS (SELECT 1 FROM stays s WHERE s.booking_id = b.id);
    `);

    const seedTx = await client.transaction("write");
    try {
      const exists = await seedTx.execute("SELECT id FROM properties LIMIT 1");
      if (exists.rows.length === 0) {
        const now = new Date().toISOString();
        const propResult = await seedTx.execute({
          sql: `INSERT INTO properties(owner_id,name,kind,segment,address,maps_url,description,contact_whatsapp,bank_info,payment_terms,facilities,is_published,reminder_days,created_at)
                VALUES(NULL,?,?,?,?,?,?,?,?,?,?,?,30,?)`,
          args: [
            "Muham Family Kost",
            "Kos",
            "Kos Putra",
            "Jl. Abdul Hakim No.1 Pasar 1, Tj. Sari, Kec. Medan Selayang, Kota Medan, Sumatera Utara 20155",
            "https://maps.app.goo.gl/FSU4TmVY8GUUkFu26",
            "Hunian kos putra di Medan Selayang dengan kamar terawat, fasilitas bersama lengkap, dan biaya sewa yang jelas.",
            "081533294188",
            "BRI 115401010462503 a.n. Erlinda br Pinem",
            "Wajib pembayaran penuh 100% melalui transfer ke rekening resmi sebelum batas waktu 24 jam.",
            "Air, Kebersihan, Perbaikan kamar, Keamanan, CCTV, Kamar mandi, Dapur, Tempat jemuran, Parkir, Listrik, Wi-Fi",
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
      } else {
        await seedTx.execute({
          sql: `UPDATE properties
                SET segment = CASE WHEN COALESCE(segment, '') = '' THEN 'Kos Putra' ELSE segment END,
                    address = CASE WHEN COALESCE(address, '') = '' THEN ? ELSE address END,
                    maps_url = CASE WHEN COALESCE(maps_url, '') = '' THEN ? ELSE maps_url END,
                    contact_whatsapp = CASE WHEN COALESCE(contact_whatsapp, '') = '' THEN ? ELSE contact_whatsapp END,
                    bank_info = CASE WHEN COALESCE(bank_info, '') = '' THEN ? ELSE bank_info END,
                    payment_terms = CASE WHEN COALESCE(payment_terms, '') IN ('', 'Wajib pembayaran penuh 100% sebelum batas waktu pembayaran.') THEN ? ELSE payment_terms END,
                    facilities = CASE WHEN facilities = 'Air, Kebersihan, Perbaikan kamar, Keamanan, CCTV' THEN ? ELSE facilities END,
                    description = CASE WHEN description IN ('', 'Hunian kosongan dengan fasilitas terawat dan biaya sewa yang jelas.') THEN ? ELSE description END
                WHERE id = 1`,
          args: [
            "Jl. Abdul Hakim No.1 Pasar 1, Tj. Sari, Kec. Medan Selayang, Kota Medan, Sumatera Utara 20155",
            "https://maps.app.goo.gl/FSU4TmVY8GUUkFu26",
            "081533294188",
            "BRI 115401010462503 a.n. Erlinda br Pinem",
            "Wajib pembayaran penuh 100% melalui transfer ke rekening resmi sebelum batas waktu 24 jam.",
            "Air, Kebersihan, Perbaikan kamar, Keamanan, CCTV, Kamar mandi, Dapur, Tempat jemuran, Parkir, Listrik, Wi-Fi",
            "Hunian kos putra di Medan Selayang dengan kamar terawat, fasilitas bersama lengkap, dan biaya sewa yang jelas.",
          ],
        });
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

function isBusyError(error: unknown): boolean {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code)
      : "";
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return code.includes("SQLITE_BUSY") || /database is locked|SQLITE_BUSY/i.test(msg);
}

export async function tx<T>(fn: () => Promise<T>): Promise<T> {
  await initDb();
  const existing = txStorage.getStore();
  if (existing) return fn();

  for (let attempt = 0; attempt < 5; attempt++) {
    let transaction: Transaction | undefined;
    try {
      transaction = await getClient().transaction("write");
      const result = await txStorage.run(transaction, fn);
      await transaction.commit();
      return result;
    } catch (error) {
      if (transaction) {
        await transaction.rollback().catch(() => {});
      }
      if (isBusyError(error) && attempt < 4) {
        await new Promise((r) => setTimeout(r, 40 + attempt * 60));
        continue;
      }
      throw error;
    } finally {
      transaction?.close();
    }
  }
  throw new Error("Transaksi basis data gagal.");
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

export function safeHttpUrl(raw: unknown): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : "";
  } catch {
    return "";
  }
}

export function whatsappHref(raw: unknown): string {
  const digits = String(raw ?? "").replace(/\D+/g, "");
  if (digits.length < 8) return "";
  const normalized = digits.startsWith("0")
    ? "62" + digits.slice(1)
    : digits.startsWith("62")
      ? digits
      : "62" + digits;
  return "https://wa.me/" + normalized;
}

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

export const PHOTO_CATEGORIES: [string, string][] = [
  ["kamar", "Kamar"],
  ["kamar_mandi", "Kamar mandi"],
  ["depan", "Bagian depan"],
  ["parkir", "Tempat parkir"],
  ["fasilitas", "Fasilitas umum"],
];

export function photoCategoryLabel(category: string): string {
  return (
    PHOTO_CATEGORIES.find(([k]) => k === category)?.[1] || "Foto properti"
  );
}

export function roleLabel(role: string): string {
  const r = role.toLowerCase();
  if (r === "admin") return "Admin";
  if (r === "pemilik") return "Pemilik";
  return "Customer";
}

export function paymentStatusLabel(status: string): string {
  switch (status) {
    case "pending":
      return "Menunggu pembayaran";
    case "submitted":
      return "Menunggu verifikasi";
    case "verified":
      return "Terverifikasi";
    case "rejected":
      return "Ditolak";
    case "cancelled":
      return "Dibatalkan";
    case "refund_pending":
      return "Menunggu pengembalian dana";
    case "refunded":
      return "Dana dikembalikan";
    case "expired":
      return "Kedaluwarsa";
    default:
      return status;
  }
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

export function hasAdminAccess(u: Row | undefined): boolean {
  if (!u) return false;
  const role = String(u.role).toLowerCase();
  return role === "admin" || role === "pemilik";
}

export function manages(u: Row | undefined, p: Row | undefined) {
  if (!p || !u) return false;
  return hasAdminAccess(u);
}

export async function columnAllowsNull(
  table: string,
  column: string,
): Promise<boolean> {
  await initDb();
  const info = await all<{ name: string; notnull: number }>(
    `PRAGMA table_info(${table})`,
  );
  const col = info.find((c) => c.name === column);
  return col ? Number(col.notnull) === 0 : true;
}

export async function event(
  b: {
    id: number;
    booking_code: string;
    customer_id: number | null;
    room_id: number;
  },
  title: string,
  msg: string,
  actorId: number | null,
) {
  const now = jakartaNow();
  const actorNullable = await columnAllowsNull("booking_history", "actor_id");
  const safeActor =
    actorId && actorId > 0 ? actorId : actorNullable ? null : 0;
  await run(
    "INSERT INTO booking_history(booking_id,event,actor_id,created_at) VALUES(?,?,?,?)",
    b.id,
    msg,
    safeActor,
    now,
  );
  const recipients = await all(
    `SELECT DISTINCT u.id FROM users u
     JOIN rooms r ON r.id = ?
     JOIN properties p ON p.id = r.property_id
     WHERE u.role IN ('admin','pemilik') OR u.id = p.owner_id OR u.id = ?`,
    b.room_id,
    b.customer_id ?? 0,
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
      await run(
        "UPDATE payments SET status='expired' WHERE booking_id=? AND status IN ('pending','rejected')",
        b.id,
      );
      await event(
        {
          id: Number(b.id),
          booking_code: String(b.booking_code),
          customer_id: b.customer_id ? Number(b.customer_id) : null,
          room_id: Number(b.room_id),
        },
        "Pesanan kedaluwarsa",
        "Kedaluwarsa",
        null,
      );
    }

    await run(
      `UPDATE owner_applications
       SET id_number = '[DIHAPUS]'
       WHERE id_number != '[DIHAPUS]'
         AND (
           status IN ('approved','rejected')
           OR julianday('now') - julianday(substr(created_at, 1, 19)) > 30
         )`,
    );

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
