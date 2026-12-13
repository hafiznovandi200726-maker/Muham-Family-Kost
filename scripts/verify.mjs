import { chromium } from "playwright-core";
import { createClient } from "@libsql/client";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { createHash, randomBytes, scryptSync } from "node:crypto";
import assert from "node:assert/strict";

const kandidat = [
  process.env.BROWSER_PATH,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);
const browserPath = kandidat.find((p) => existsSync(p));
if (!browserPath)
  throw new Error(
    "Browser tidak ditemukan. Isi BROWSER_PATH dengan lokasi Chrome atau Edge.",
  );

const dataDir = path.resolve(process.env.MITRA_DATA_DIR || "./data");
mkdirSync(dataDir, { recursive: true });
const port = Number(process.env.TEST_PORT || 4317),
  base = "http://127.0.0.1:" + port;

const server = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "-p",
    String(port),
    "-H",
    "127.0.0.1",
  ],
  {
    env: { ...process.env, MITRA_DATA_DIR: dataDir },
    stdio: "inherit",
    windowsHide: true,
  },
);

const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
const authToken = process.env.TURSO_AUTH_TOKEN?.trim();
const db = createClient({
  url: tursoUrl || `file:${path.join(dataDir, "muham-kost.db")}`,
  ...(authToken ? { authToken } : {}),
});

let browser;
try {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(base)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }

  const pass = randomBytes(12).toString("hex");
  const salt = randomBytes(16).toString("hex"),
    hash = salt + "." + scryptSync(pass, salt, 64).toString("hex");
  const recovery = createHash("sha256").update("verify-code").digest("hex");
  const now = new Date().toISOString();

  for (const role of ["customer", "admin", "pemilik"]) {
    await db.execute({
      sql: "INSERT OR IGNORE INTO users(name,email,password_hash,role,recovery_code,created_at) VALUES(?,?,?,?,?,?)",
      args: [
        role.charAt(0).toUpperCase() + role.slice(1),
        (role + "@test.example").toLowerCase(),
        hash,
        role,
        recovery,
        now,
      ],
    });
  }

  await db.execute("UPDATE rooms SET status='perbaikan' WHERE id>22");
  await db.execute(
    "INSERT INTO promos(property_id,room_type,kind,value,start_date,end_date) VALUES(1,'Kamar kosongan','persen',10,'2000-01-01','2099-01-01')",
  );

  const today = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Asia/Jakarta",
  });
  for (let i = 1; i <= 12; i++) {
    await db.execute({
      sql: `INSERT OR IGNORE INTO bookings(
        booking_code,customer_id,room_id,resident_name,start_date,end_date,
        base_price,discount_amount,total_price,rate_snapshot,unit_snapshot,
        type_snapshot,status,payment_deadline,created_at
      ) VALUES(?,0,?,'Penghuni uji','2020-01-01','2099-01-01',6000000,0,6000000,6000000,'tahunan','Kamar kosongan','checkin',0,?)`,
      args: ["lama-" + i, i, today],
    });
    await db.execute({
      sql: "UPDATE rooms SET status='dihuni' WHERE id=?",
      args: [i],
    });
  }

  browser = await chromium.launch({
    executablePath: browserPath,
    headless: true,
  });
  const c = await browser.newContext(),
    p = await c.newPage();
  p.setDefaultTimeout(12000);

  for (const width of [360, 375, 768, 1280]) {
    await p.setViewportSize({ width, height: 850 });
    for (const route of ["/", "/kamar", "/masuk"]) {
      await p.goto(base + route);
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        route + " overflow " + width,
      );
    }
  }

  const login = async (page, role) => {
    await page.goto(base + "/masuk");
    await page
      .getByLabel("Email", { exact: true })
      .fill(role + "@test.example");
    await page.getByLabel("Kata sandi", { exact: true }).fill(pass);
    await page.getByRole("button", { name: "Masuk akun", exact: true }).click();
    await page.waitForURL("**/akun");
  };

  await p.setViewportSize({ width: 360, height: 800 });
  await login(p, "customer");
  await p.goto(base + "/kamar");
  await p.getByText(/10 kamar tersedia/).waitFor();
  await p.getByText("Total Rp5.400.000").waitFor();

  const p2 = await c.newPage();
  await p2.goto(base + "/kamar");
  await Promise.all(
    [p, p2].map((page) =>
      page.getByRole("button", { name: "Konfirmasi pesanan" }).click(),
    ),
  );
  await p.waitForTimeout(500);

  const booked = await db.execute("SELECT * FROM bookings WHERE customer_id=1");
  assert.equal(booked.rows.length, 1);
  const b = booked.rows[0];
  const bookingCode = String(b.booking_code);

  await p.goto(base + "/akun?tab=pesanan");
  await p.locator("summary").filter({ hasText: bookingCode }).click();
  await p
    .locator("input[type=file]")
    .setInputFiles({
      name: "uji.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\nBukti transfer pengujian"),
    });
  await p.getByRole("button", { name: "Kirim bukti" }).click();
  await p
    .locator(".order summary b")
    .filter({ hasText: "Menunggu verifikasi" })
    .first()
    .waitFor();
  assert.equal(
    (await c.request.get(base + "/api/bukti/" + bookingCode)).status(),
    200,
  );

  const other = await browser.newContext();
  const owner = await other.newPage();
  await login(owner, "pemilik");
  assert.equal(
    (await other.request.get(base + "/api/bukti/" + bookingCode)).status(),
    404,
  );

  const a = await browser.newContext(),
    admin = await a.newPage();
  await login(admin, "admin");
  await admin.getByText("54,5% (12/22)").waitFor();
  await admin.goto(base + "/akun?tab=pesanan&code=" + bookingCode);
  const order = admin.locator("details.order").first();
  const expand = async () => {
    if (
      !(await order.getAttribute("open")) &&
      !(await order.evaluate((e) => e.open))
    )
      await order.locator("summary").first().click();
  };
  await expand();
  await order.getByRole("button", { name: "Setujui pembayaran" }).click();
  await admin.waitForURL("**/akun?tab=pesanan");
  await expand();
  await order.getByRole("button", { name: "Check-in penghuni" }).click();
  await order.getByText("Dihuni", { exact: true }).first().waitFor();
  await expand();
  await order.getByLabel("Nama tamu").fill("Tamu uji");
  await order.getByRole("button", { name: "Catat kunjungan" }).click();
  await order.getByText(/Tamu uji/).waitFor({ state: "attached" });
  await expand();
  await order.getByRole("button", { name: "Catat tamu keluar" }).click();
  await order
    .getByRole("button", { name: "Catat tamu keluar" })
    .waitFor({ state: "detached" });
  await expand();
  await order.getByRole("button", { name: "Check-out penghuni" }).click();
  await order.getByText("Selesai", { exact: true }).first().waitFor();
  const guestCheck = await db.execute("SELECT check_out_time FROM guest_logs");
  assert(guestCheck.rows[0]?.check_out_time);

  for (const [q, v] of [
    ["Berapa tarif?", "Rp6.000.000"],
    ["Apa fasilitasnya?", "CCTV"],
    ["Apakah listrik termasuk?", "belum tercatat"],
  ]) {
    const r = await fetch(base + "/api/chat", {
      method: "POST",
      body: JSON.stringify({ q }),
    });
    assert((await r.json()).answer.includes(v));
  }

  await admin.goto(base + "/akun?tab=properti");
  const create = admin
    .locator("details")
    .filter({ has: admin.locator("summary", { hasText: "Tambah properti" }) })
    .first();
  await create.locator("summary").first().click();
  await create.getByLabel("Nama properti").fill("Hotel Uji");
  await create.locator("select[name=kind]").selectOption("Hotel");
  await create.getByLabel("Fasilitas termasuk").fill("Air");
  await create.locator("select[name=owner]").selectOption("3");
  await create.getByLabel("Tampilkan dalam katalog").check();
  await create.getByRole("button", { name: "Simpan properti" }).click();
  await admin.getByRole("heading", { name: "Hotel Uji" }).waitFor();

  await owner.goto(base + "/akun?tab=properti");
  const hotel = owner
    .locator("section.panel")
    .filter({ has: owner.getByRole("heading", { name: "Hotel Uji" }) });
  await hotel.getByText("Tambah tipe kamar", { exact: true }).click();
  const type = hotel
    .locator("form")
    .filter({ has: owner.getByRole("button", { name: "Simpan tipe" }) });
  await type.getByLabel("Nama tipe").fill("Single");
  await type.getByLabel("Ukuran dan fasilitas khusus").fill("12 m²");
  await type.getByLabel("Harga (Rp)").fill("250000");
  await type.getByLabel("Satuan").selectOption("harian");
  await type.getByRole("button").click();
  await hotel.getByRole("heading", { name: "Single" }).waitFor();
  await hotel.getByText("Unit kamar (0)").click();
  const room = hotel
    .locator("form")
    .filter({ has: owner.getByRole("button", { name: "Simpan unit" }) });
  await room.getByLabel("Nomor kamar baru atau lama").fill("101");
  await room.getByRole("button").click();
  await hotel.getByText("Unit kamar (1)").waitFor();

  await p.goto(base + "/akun?tab=notifikasi");
  await p.getByRole("button", { name: "Tandai semua dibaca" }).click();
  await p
    .getByText(/Dibaca ·/)
    .first()
    .waitFor();

  const fresh = await browser.newContext(),
    reg = await fresh.newPage();
  await reg.goto(base + "/masuk?mode=daftar");
  await reg.getByLabel("Nama lengkap").fill("Penghuni baru");
  await reg.getByLabel("Email", { exact: true }).fill("baru@test.example");
  await reg.getByLabel("Kata sandi", { exact: true }).fill(pass);
  await reg.getByRole("button", { name: "Buat akun" }).click();
  await reg.getByRole("status").filter({ hasText: "Akun dibuat" }).waitFor();
  const code = (
    await reg.getByRole("status").filter({ hasText: "Akun dibuat" }).innerText()
  )
    .split(": ")
    .pop();
  await reg.goto(base + "/masuk?mode=pulihkan");
  await reg.getByLabel("Email", { exact: true }).fill("baru@test.example");
  await reg.getByLabel("Kode pemulihan").fill(code);
  await reg.getByLabel("Kata sandi baru").fill(pass + "x");
  await reg.getByRole("button", { name: "Pulihkan akun" }).click();
  await reg
    .getByRole("status")
    .filter({ hasText: "Kata sandi diperbarui" })
    .waitFor();

  await p.goto(base);
  await p.setViewportSize({ width: 1280, height: 900 });
  await p.evaluate(() => document.fonts.ready);
  assert.equal(
    await p
      .locator("body")
      .evaluate((e) => getComputedStyle(e).backgroundColor),
    "rgb(248, 246, 241)",
  );
  assert(
    (
      await p.locator("h1").evaluate((e) => getComputedStyle(e).fontFamily)
    ).includes("DM Sans"),
  );
  await p.screenshot({ path: "/tmp/beranda.png" });
  console.log("Preview hasil uji:", "/tmp/beranda.png");
  console.log(
    "PASS: 4 viewport widths, search, concurrent reservation, discount, proof authorization, occupancy, approval, stay, guest, checkout and catalog chat.",
  );
} finally {
  await browser?.close();
  db.close();
  server.kill();
}
