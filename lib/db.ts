import "server-only";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import {
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { cookies } from "next/headers";
export type Row = Record<string, string | number>;
const dir = process.env.MITRA_DATA_DIR || "data";
mkdirSync(dir, { recursive: true });
export const db = new DatabaseSync(dir + "/mitra.sqlite");
db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT,email TEXT UNIQUE,hash TEXT,role TEXT,recovery TEXT);
CREATE TABLE IF NOT EXISTS attempts(key TEXT PRIMARY KEY,count INTEGER,since INTEGER);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,uid INTEGER,expires INTEGER);
CREATE TABLE IF NOT EXISTS props(id INTEGER PRIMARY KEY,name TEXT,kind TEXT,location TEXT,contact TEXT,owner INTEGER,published INTEGER,facilities TEXT,reminder INTEGER DEFAULT 30);
CREATE TABLE IF NOT EXISTS photos(pid INTEGER PRIMARY KEY,content BLOB,mime TEXT,alt TEXT);
CREATE TABLE IF NOT EXISTS types(id INTEGER PRIMARY KEY,pid INTEGER,name TEXT,size TEXT,price INTEGER,unit TEXT);
CREATE TABLE IF NOT EXISTS rooms(id INTEGER PRIMARY KEY,tid INTEGER,num TEXT,repair INTEGER DEFAULT 0,pid INTEGER,UNIQUE(pid,num));
CREATE TABLE IF NOT EXISTS promos(id INTEGER PRIMARY KEY,tid INTEGER,kind TEXT,value INTEGER,start TEXT,end TEXT);
CREATE TABLE IF NOT EXISTS bookings(id TEXT PRIMARY KEY,uid INTEGER,rid INTEGER,start TEXT,end TEXT,base INTEGER,discount INTEGER,total INTEGER,status TEXT,deadline INTEGER,created TEXT,paid TEXT,refund INTEGER DEFAULT 0,proof BLOB,mime TEXT,resident TEXT);
CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY,bid TEXT,event TEXT,actor INTEGER,at TEXT);
CREATE TABLE IF NOT EXISTS notices(id INTEGER PRIMARY KEY,uid INTEGER,message TEXT,seen INTEGER DEFAULT 0,tag TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS maintenance(id INTEGER PRIMARY KEY,rid INTEGER,start TEXT,end TEXT);
CREATE TABLE IF NOT EXISTS stays(bid TEXT PRIMARY KEY,arrival TEXT,departure TEXT);
CREATE TABLE IF NOT EXISTS refunds(bid TEXT PRIMARY KEY,value INTEGER,at TEXT);
CREATE TABLE IF NOT EXISTS snapshots(bid TEXT PRIMARY KEY,rate INTEGER,unit TEXT,typename TEXT);
CREATE TABLE IF NOT EXISTS guests(id INTEGER PRIMARY KEY,bid TEXT,name TEXT,arrival TEXT,departure TEXT);`);
db.exec(
  "UPDATE props SET name='Muham Family Kost' WHERE lower(replace(replace(replace(trim(name),'-',''),'_',''),' ',''))='kosmitra'",
);
export const all = (sql: string, ...args: (string | number)[]) =>
  db.prepare(sql).all(...args) as Row[];
export const one = (sql: string, ...args: (string | number)[]) =>
  all(sql, ...args)[0];
export const run = (
  sql: string,
  ...args: (string | number | Buffer | null)[]
) => db.prepare(sql).run(...args);
export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
export function hash(s: string) {
  const salt = randomBytes(16).toString("hex");
  return salt + "." + scryptSync(s, salt, 64).toString("hex");
}
export function matches(s: string, h: string) {
  const [salt, key] = h.split(".");
  return timingSafeEqual(scryptSync(s, salt, 64), Buffer.from(key, "hex"));
}
export function tx<T>(fn: () => T) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const v = fn();
    db.exec("COMMIT");
    return v;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export const today = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });
export const active =
  "('Menunggu pembayaran','Menunggu verifikasi','Terkonfirmasi','Dihuni')";
export const money = (n: string | number) =>
  "Rp" + Number(n).toLocaleString("id-ID");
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
  if (unit === "tahun") {
    d.setUTCFullYear(d.getUTCFullYear() + len);
    if (d.getUTCMonth() !== m) d.setUTCDate(0);
  } else d.setUTCDate(d.getUTCDate() + len);
  return d.toISOString().slice(0, 10);
}
export function price(t: Row, len: number) {
  const base = Number(t.price) * len;
  const promos = all(
    "SELECT * FROM promos WHERE tid=? AND start<=? AND end>=?",
    t.id,
    today(),
    today(),
  );
  const discount = Math.min(
    base,
    Math.max(
      0,
      ...promos.map((p) =>
        p.kind === "persen"
          ? Math.round((base * Number(p.value)) / 100)
          : Number(p.value),
      ),
    ),
  );
  return { base, discount, total: base - discount };
}
export function available(tid: number, start: string, end: string) {
  return all(
    `SELECT * FROM rooms r WHERE tid=? AND repair=0 AND NOT EXISTS(SELECT 1 FROM maintenance m WHERE m.rid=r.id AND m.start<? AND m.end>?) AND NOT EXISTS(SELECT 1 FROM bookings b WHERE b.rid=r.id AND b.status IN ${active} AND (b.status!='Menunggu pembayaran' OR b.deadline>?) AND b.start<? AND b.end>?) ORDER BY num`,
    tid,
    end,
    start,
    Date.now(),
    end,
    start,
  );
}
export async function user() {
  const token = (await cookies()).get("mitra")?.value;
  return token
    ? one(
        "SELECT u.id,u.name,u.email,u.role FROM users u JOIN sessions s ON s.uid=u.id WHERE s.token=? AND expires>?",
        digest(token),
        Date.now(),
      )
    : undefined;
}
export function manages(u: Row | undefined, p: Row | undefined) {
  return (
    !!p &&
    !!u &&
    (u.role === "Admin" || (u.role === "Pemilik" && u.id === p.owner))
  );
}
export function event(b: Row, msg: string, actor: number) {
  run(
    "INSERT INTO history(bid,event,actor,at) VALUES(?,?,?,?)",
    b.id,
    msg,
    actor,
    new Date().toISOString(),
  );
  for (const u of all(
    "SELECT DISTINCT u.id FROM users u JOIN rooms r ON r.id=? JOIN props p ON p.id=r.pid WHERE u.role='Admin' OR u.id=p.owner OR u.id=?",
    b.rid,
    b.uid,
  ))
    run(
      "INSERT INTO notices(uid,message) VALUES(?,?)",
      u.id,
      b.id + " · " + msg,
    );
}
export function refresh() {
  tx(() => {
    for (const b of all(
      "SELECT * FROM bookings WHERE status='Menunggu pembayaran' AND deadline<=?",
      Date.now(),
    )) {
      run("UPDATE bookings SET status='Kedaluwarsa' WHERE id=?", b.id);
      event(b, "Kedaluwarsa", 0);
    }
    for (const b of all(
      `SELECT b.*,p.owner FROM bookings b JOIN rooms r ON r.id=b.rid JOIN props p ON p.id=r.pid WHERE (b.status='Dihuni' AND b.end BETWEEN ? AND date(?, '+'||p.reminder||' days')) OR (b.status='Menunggu pembayaran' AND deadline<?)`,
      today(),
      today(),
      Date.now() + 6 * 3600000,
    )) {
      for (const id of [b.uid, b.owner])
        run(
          "INSERT OR IGNORE INTO notices(uid,message,tag) VALUES(?,?,?)",
          id,
          b.id +
            (b.status === "Dihuni"
              ? " · Sewa berakhir " + b.end
              : " · Tenggat pembayaran mendekat"),
          [id, b.id, b.status, b.deadline].join("-"),
        );
    }
  });
}
tx(() => {
  if (one("SELECT id FROM props LIMIT 1")) return;
  run(
    "INSERT INTO props(name,kind,location,contact,owner,published,facilities) VALUES(?,?,?,?,?,?,?)",
    "Muham Family Kost",
    "Kos",
    "",
    "",
    0,
    1,
    "Air, Kebersihan, Perbaikan kamar, Keamanan, CCTV",
  );
  run(
    "INSERT INTO types(pid,name,size,price,unit) VALUES(1,?,?,?,?)",
    "Kamar kosongan",
    "3 × 4 meter, di luar kamar mandi",
    6000000,
    "tahun",
  );
  for (let i = 1; i <= 24; i++)
    run(
      "INSERT INTO rooms(tid,num,pid) VALUES(1,?,1)",
      String(i).padStart(2, "0"),
    );
});
