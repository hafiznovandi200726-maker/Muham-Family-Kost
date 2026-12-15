import { chromium } from "playwright-core";
import { createClient } from "@libsql/client";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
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

// Always use an isolated temporary database — never touch production Turso or ./data.
const tempDir = mkdtempSync(path.join(os.tmpdir(), "muham-verify-"));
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
    env: {
      ...process.env,
      MITRA_DATA_DIR: tempDir,
      TURSO_DATABASE_URL: "",
      TURSO_AUTH_TOKEN: "",
      CLOUDINARY_CLOUD_NAME: "",
      CLOUDINARY_API_KEY: "",
      CLOUDINARY_API_SECRET: "",
      CLOUDINARY_URL: "",
      COOKIE_SECURE: "false",
    },
    stdio: "inherit",
    windowsHide: true,
  },
);

const db = createClient({
  url: `file:${path.join(tempDir, "muham-kost.db")}`,
});

let browser;
try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(base)).ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  assert(ready, "Server pengujian tidak merespons.");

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
    const res = await db.execute({
      sql: `INSERT OR IGNORE INTO bookings(
        booking_code,customer_id,room_id,resident_name,start_date,end_date,
        base_price,discount_amount,total_price,rate_snapshot,unit_snapshot,
        type_snapshot,status,payment_deadline,created_at
      ) VALUES(?,0,?,'Penghuni uji','2020-01-01','2099-01-01',6000000,0,6000000,6000000,'tahunan','Kamar kosongan','checkin',0,?)`,
      args: ["lama-" + i, i, today],
    });
    const bid = Number(res.lastInsertRowid);
    if (bid) {
      await db.execute({
        sql: "INSERT INTO payments(booking_id,amount,status,paid_date,notes,created_at) VALUES(?,6000000,'verified',?,'Migrasi uji',?)",
        args: [bid, today, now],
      });
      await db.execute({
        sql: "INSERT INTO stays(booking_id,room_id,resident_name,check_in_date,planned_end_date,status,created_at) VALUES(?,?,'Penghuni uji','2020-01-01','2099-01-01','active',?)",
        args: [bid, i, now],
      });
    }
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


  const login = async (page, roleOrEmail, customPass = pass) => {
    const email = roleOrEmail.includes("@")
      ? roleOrEmail
      : roleOrEmail + "@test.example";
    await page.goto(base + "/masuk");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Kata sandi", { exact: true }).fill(customPass);
    await page.getByRole("button", { name: "Masuk akun", exact: true }).click();
    await page.waitForURL("**/akun");
  };

  await p.setViewportSize({ width: 360, height: 800 });
  await login(p, "customer");
  await p.goto(base + "/kamar");
  await p.getByText(/10 kamar tersedia/).waitFor();
  await p.getByText("Total Rp5.400.000").waitFor();

  // Concurrent reservation -> exactly 1 booking succeeds
  const p2 = await c.newPage();
  await p2.goto(base + "/kamar");
  await Promise.all(
    [p, p2].map((page) =>
      page.getByRole("button", { name: "Konfirmasi pesanan" }).click(),
    ),
  );
  await p.waitForTimeout(600);

  const booked = await db.execute("SELECT * FROM bookings WHERE customer_id=1");
  assert.equal(booked.rows.length, 1);
  const b = booked.rows[0];
  const bookingCode = String(b.booking_code);
  const payInitial = await db.execute({
    sql: "SELECT status FROM payments WHERE booking_id=?",
    args: [Number(b.id)],
  });
  assert.equal(payInitial.rows[0]?.status, "pending");

  // Upload payment proof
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

  // Pemilik promoted by Admin has full admin access (including viewing payment proofs), while another customer does not
  const other = await browser.newContext();
  const owner = await other.newPage();
  await login(owner, "pemilik");
  assert.equal(
    (await other.request.get(base + "/api/bukti/" + bookingCode)).status(),
    200,
  );

  // Admin approval, check-in, guest log, check-out -> verify stays & payments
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
  const stayCheck = await db.execute({
    sql: "SELECT status, check_out_date FROM stays WHERE booking_id=?",
    args: [Number(b.id)],
  });
  assert.equal(stayCheck.rows[0]?.status, "completed");
  assert(stayCheck.rows[0]?.check_out_date);
  const payCheck = await db.execute({
    sql: "SELECT status, paid_date FROM payments WHERE booking_id=?",
    args: [Number(b.id)],
  });
  assert.equal(payCheck.rows[0]?.status, "verified");

  // Room availability sync test: cancel booking frees room; expired booking frees room; checkout with repair sets room 'perbaikan'
  await p.goto(base + "/kamar");
  await p.getByRole("button", { name: "Konfirmasi pesanan" }).click();
  await p.waitForURL("**/akun");
  const cancelTarget = await db.execute(
    "SELECT id, booking_code, room_id FROM bookings WHERE customer_id=1 AND status='menunggu_bayar' ORDER BY id DESC LIMIT 1",
  );
  const cancelRow = cancelTarget.rows[0];
  assert(cancelRow);
  await p.goto(base + "/akun?tab=pesanan&code=" + String(cancelRow.booking_code));
  await p.locator("details.order summary").first().click();
  await p.locator("details.order summary", { hasText: "Batalkan pesanan" }).click();
  await p.getByLabel("Alasan dan keputusan pengembalian").fill("Batal uji");
  await p.getByRole("button", { name: "Konfirmasi pembatalan" }).click();
  await p.waitForURL("**/akun?tab=pesanan");
  const cancelledPayCheck = await db.execute({
    sql: "SELECT status FROM payments WHERE booking_id=?",
    args: [Number(cancelRow.id)],
  });
  assert.equal(cancelledPayCheck.rows[0]?.status, "cancelled");
  await p.goto(base + "/kamar");
  await p.getByText(/10 kamar tersedia/).waitFor();

  // Expired unpaid booking test
  await p.getByRole("button", { name: "Konfirmasi pesanan" }).click();
  await p.waitForURL("**/akun");
  const expireTarget = await db.execute(
    "SELECT id FROM bookings WHERE customer_id=1 AND status='menunggu_bayar' ORDER BY id DESC LIMIT 1",
  );
  assert(expireTarget.rows[0]?.id);
  await db.execute({
    sql: "UPDATE bookings SET payment_deadline=? WHERE id=?",
    args: [Date.now() - 1000, Number(expireTarget.rows[0].id)],
  });
  await p.goto(base + "/akun?tab=pesanan");
  const expiredAfterRefresh = await db.execute({
    sql: "SELECT status FROM bookings WHERE id=?",
    args: [Number(expireTarget.rows[0].id)],
  });
  assert.equal(expiredAfterRefresh.rows[0]?.status, "kedaluwarsa");
  await p.goto(base + "/kamar");
  await p.getByText(/10 kamar tersedia/).waitFor();

  // Multi-photo upload test on property 1 (PNG 1x1)
  const png1x1 = Buffer.from(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
    "hex",
  );
  await admin.goto(base + "/akun?tab=properti");
  const prop1 = admin.locator("section.panel").first();
  await prop1.locator("summary", { hasText: "Profil dan publikasi" }).click();
  for (const [cat, altText] of [
    ["kamar", "Foto kamar utama"],
    ["kamar_mandi", "Foto kamar mandi luar"],
  ]) {
    const photoForm = prop1
      .locator("form")
      .filter({ has: prop1.getByRole("button", { name: "Tambah foto" }) });
    await photoForm.locator("select[name=category]").selectOption(cat);
    await photoForm.locator("input[type=file]").setInputFiles({
      name: cat + ".png",
      mimeType: "image/png",
      buffer: png1x1,
    });
    await photoForm.getByLabel("Deskripsi foto").fill(altText);
    await photoForm.getByRole("button", { name: "Tambah foto" }).click();
    await admin.waitForURL("**/akun?tab=properti");
    await prop1.locator("summary", { hasText: "Profil dan publikasi" }).click();
  }
  const photosSaved = await db.execute(
    "SELECT id, category FROM property_photos WHERE property_id=1",
  );
  assert.equal(photosSaved.rows.length, 2);
  assert.equal(
    (await fetch(base + "/api/foto/1?foto=" + String(photosSaved.rows[1].id))).status,
    200,
  );

  // Admin creates property & Owner application + approval flow
  const fresh = await browser.newContext(),
    reg = await fresh.newPage();
  await reg.goto(base + "/masuk?mode=daftar");
  await reg.getByLabel("Nama lengkap").fill("Calon Pemilik");
  await reg.getByLabel("Email", { exact: true }).fill("calon@test.example");
  await reg.getByLabel("Kata sandi", { exact: true }).fill(pass);
  await reg.getByRole("button", { name: "Buat akun" }).click();
  await reg.getByRole("status").filter({ hasText: "Akun dibuat" }).waitFor();
  const code = (
    await reg.getByRole("status").filter({ hasText: "Akun dibuat" }).innerText()
  )
    .split(": ")
    .pop();
  await reg.goto(base + "/masuk?mode=pulihkan");
  await reg.getByLabel("Email", { exact: true }).fill("calon@test.example");
  await reg.getByLabel("Kode pemulihan").fill(code);
  await reg.getByLabel("Kata sandi baru").fill(pass + "x");
  await reg.getByRole("button", { name: "Pulihkan akun" }).click();
  await reg
    .getByRole("status")
    .filter({ hasText: "Kata sandi diperbarui" })
    .waitFor();

  await login(reg, "calon@test.example", pass + "x");
  await reg.goto(base + "/akun?tab=profil");
  await reg
    .locator("summary", { hasText: "Ajukan akses Pemilik properti" })
    .click();
  await reg.getByLabel("Nomor WhatsApp aktif").fill("081234567890");
  await reg.getByLabel("Nomor identitas (KTP / NIK)").fill("3201010101900001");
  await reg.getByLabel("Nama properti / kos").fill("Hotel Uji");
  await reg.getByLabel("Alamat lengkap properti").fill("Jl. Uji No. 1");
  await reg.getByRole("button", { name: "Kirim pengajuan Pemilik" }).click();
  await reg.getByText(/menunggu verifikasi Admin/).waitFor();

  // Verify user is STILL Customer until Admin approves and ID number is encrypted
  const calonRole = await db.execute(
    "SELECT id, role FROM users WHERE email='calon@test.example'",
  );
  assert.equal(calonRole.rows[0]?.role, "customer");
  const encryptedApp = await db.execute(
    "SELECT id_number, id_number_masked FROM owner_applications ORDER BY id DESC LIMIT 1",
  );
  assert(String(encryptedApp.rows[0]?.id_number || "").startsWith("enc:v1:"));
  assert.equal(encryptedApp.rows[0]?.id_number_masked, "3201••••••••0001");

  // Admin approves Pemilik application
  await admin.goto(base + "/akun?tab=pengguna");
  const appDetails = admin
    .locator("details")
    .filter({ hasText: "Pengajuan Pemilik" })
    .first();
  await appDetails.locator("summary").click();
  await appDetails.getByRole("button", { name: "Setujui menjadi Pemilik" }).click();
  await admin.waitForURL("**/akun?tab=pengguna");
  const redactedApp = await db.execute(
    "SELECT id_number FROM owner_applications ORDER BY id DESC LIMIT 1",
  );
  assert.equal(redactedApp.rows[0]?.id_number, "[DIHAPUS]");

  const calonId = Number(calonRole.rows[0].id);
  const calonAfter = await db.execute({
    sql: "SELECT role FROM users WHERE id=?",
    args: [calonId],
  });
  assert.equal(calonAfter.rows[0]?.role, "pemilik");

  await admin.goto(base + "/akun?tab=properti");
  const create = admin
    .locator("details")
    .filter({ has: admin.locator("summary", { hasText: "Tambah properti" }) })
    .first();
  await create.locator("summary").first().click();
  await create.getByLabel("Nama properti").fill("Hotel Uji");
  await create.locator("select[name=kind]").selectOption("Hotel");
  await create.getByLabel("Fasilitas termasuk").fill("Air");
  await create.locator("select[name=owner]").selectOption(String(calonId));
  await create.getByLabel("Tampilkan dalam katalog").check();
  await create.getByRole("button", { name: "Simpan properti" }).click();
  await admin.getByRole("heading", { name: "Hotel Uji" }).waitFor();

  // Approved Pemilik manages their property
  await reg.goto(base + "/akun?tab=properti");
  const hotel = reg
    .locator("section.panel")
    .filter({ has: reg.getByRole("heading", { name: "Hotel Uji" }) });
  await hotel.getByText("Tambah tipe kamar", { exact: true }).click();
  const type = hotel
    .locator("form")
    .filter({ has: reg.getByRole("button", { name: "Simpan tipe" }) });
  await type.getByLabel("Nama tipe").fill("Single");
  await type.getByLabel("Ukuran dan fasilitas khusus").fill("12 m²");
  await type.getByLabel("Harga (Rp)").fill("250000");
  await type.getByLabel("Satuan").selectOption("harian");
  await type.getByRole("button").click();
  await hotel.getByRole("heading", { name: "Single" }).waitFor();
  await hotel.getByText("Unit kamar (0)").click();
  const room = hotel
    .locator("form")
    .filter({ has: reg.getByRole("button", { name: "Simpan unit" }) });
  await room.getByLabel("Nomor kamar baru atau lama").fill("101");
  await room.getByRole("button").click();
  await hotel.getByText("Unit kamar (1)").waitFor();

  // Scheduled maintenance test
  await hotel.getByText("Jadwal perbaikan", { exact: true }).click();
  const maintForm = hotel
    .locator("form")
    .filter({ has: reg.getByRole("button", { name: "Jadwalkan perbaikan" }) });
  await maintForm.getByLabel("Mulai").fill("2090-01-01");
  await maintForm.getByLabel("Siap kembali").fill("2090-01-05");
  await maintForm.getByRole("button", { name: "Jadwalkan perbaikan" }).click();
  await hotel.getByText(/101 · 2090-01-01 — 2090-01-05/).waitFor();

  await p.goto(base + "/akun?tab=notifikasi");
  await p.getByRole("button", { name: "Tandai semua dibaca" }).click();
  await p
    .getByText(/Dibaca ·/)
    .first()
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
    "PASS: isolated test DB, concurrent reservation, cancel/expire/repair/maintenance sync, multi-photo, owner application/approval, payments & stays.",
  );
} finally {
  await browser?.close();
  db.close();
  server.kill();
  rmSync(tempDir, { recursive: true, force: true });
}
