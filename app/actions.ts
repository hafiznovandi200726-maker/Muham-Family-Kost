"use server";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { hasCloudinary, uploadToCloudinary } from "@/lib/cloudinary";
import {
  PHOTO_CATEGORIES,
  all,
  available,
  columnAllowsNull,
  digest,
  encryptSensitive,
  event,
  hasAdminAccess,
  hash,
  initDb,
  jakartaNow,
  manages,
  maskIdNumber,
  matches,
  money,
  normalizeUnit,
  one,
  period,
  price,
  proofsDir,
  refresh,
  run,
  safeHttpUrl,
  today,
  tx,
  user,
} from "@/lib/db";

export type Result = { error?: string; success?: string };

export async function submit(_: Result, f: FormData): Promise<Result> {
  const s = (k: string) => String(f.get(k) ?? "").trim();
  const req = (k: string) => {
    const v = s(k);
    if (!v || v.length > 2000) throw Error("Lengkapi kolom " + k + ".");
    return v;
  };
  const n = (k: string, min = 0) => {
    const v = Number(req(k));
    if (!Number.isSafeInteger(v) || v < min || v > 1e12)
      throw Error("Nilai " + k + " tidak valid.");
    return v;
  };
  const fail: (msg: string) => never = (msg: string) => {
    throw Error(msg);
  };
  const op = s("op");
  let dest = "/akun";

  try {
    await initDb();
    const jar = await cookies();
    const hdrs = await headers();
    const forwardedProto = hdrs.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const secureCookie =
      process.env.COOKIE_SECURE === "true" ||
      (process.env.COOKIE_SECURE !== "false" && forwardedProto === "https");
    const u = await user();

    if (op === "logout") {
      await run(
        "DELETE FROM sessions WHERE token=?",
        digest(jar.get("mitra")?.value || ""),
      );
      jar.set("mitra", "", {
        httpOnly: true,
        sameSite: secureCookie ? "none" : "lax",
        secure: secureCookie,
        maxAge: 0,
        path: "/",
      });
      dest = "/";
    } else if (["login", "register", "recover", "claim_admin"].includes(op)) {
      const email = req("email").toLowerCase(),
        pass = String(f.get("password") || "");
      if (!/^\S+@\S+\.\S+$/.test(email) || pass.length > 256)
        fail("Periksa email dan kata sandi.");

      const attemptKey = digest(op + "|" + email);
      const limit = await one("SELECT * FROM attempts WHERE key=?", attemptKey);
      if (
        limit &&
        Number(limit.since) > Date.now() - 900000 &&
        Number(limit.count) >= 12
      )
        fail("Terlalu banyak percobaan. Coba kembali dalam 15 menit.");

      await run("DELETE FROM attempts WHERE since < ?", Date.now() - 900000);
      await run(
        "INSERT INTO attempts(key,count,since) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1",
        attemptKey,
        Date.now(),
      );

      if (op === "claim_admin") {
        if (pass.length < 12) fail("Kata sandi Admin minimal 12 karakter.");
        const name = req("name");
        const code = randomBytes(16).toString("hex");
        await tx(async () => {
          const existingAdmin = await one(
            "SELECT id FROM users WHERE role='admin' LIMIT 1",
          );
          if (existingAdmin)
            fail("Akun Admin sudah tersedia. Silakan masuk.");
          const existingEmail = await one(
            "SELECT id FROM users WHERE email=?",
            email,
          );
          if (existingEmail)
            fail("Email sudah terdaftar. Gunakan email lain untuk Admin.");
          await run(
            "INSERT INTO users(name,email,password_hash,role,recovery_code,created_at) VALUES(?,?,?,'admin',?,?)",
            name,
            email,
            hash(pass),
            digest(code),
            jakartaNow(),
          );
        });
        return {
          success:
            "Akun Admin pertama dibuat. Simpan kode pemulihan ini di tempat aman, lalu masuk: " +
            code,
        };
      }

      const account = await one("SELECT * FROM users WHERE email=?", email);

      if (op === "register") {
        if (account) fail("Email sudah digunakan.");
        if (pass.length < 10) fail("Gunakan minimal 10 karakter.");
        const code = randomBytes(16).toString("hex");
        await run(
          "INSERT INTO users(name,email,password_hash,role,recovery_code,created_at) VALUES(?,?,?,'customer',?,?)",
          req("name"),
          email,
          hash(pass),
          digest(code),
          jakartaNow(),
        );
        return {
          success:
            "Akun dibuat. Simpan kode pemulihan ini di tempat aman, lalu masuk: " +
            code,
        };
      }

      if (op === "recover") {
        if (
          !account ||
          account.recovery_code !== digest(req("code")) ||
          pass.length < 10
        )
          fail("Kode tidak cocok atau kata sandi kurang dari 10 karakter.");
        const code = randomBytes(16).toString("hex");
        await tx(async () => {
          await run(
            "UPDATE users SET password_hash=?, recovery_code=? WHERE id=?",
            hash(pass),
            digest(code),
            account.id,
          );
          await run("DELETE FROM sessions WHERE user_id=?", account.id);
        });
        return {
          success: "Kata sandi diperbarui. Simpan kode pemulihan baru: " + code,
        };
      }

      if (
        !account ||
        !account.password_hash ||
        !matches(pass, String(account.password_hash))
      )
        fail("Email atau kata sandi salah.");

      await run("DELETE FROM attempts WHERE key=?", attemptKey);
      const token = randomBytes(32).toString("hex");
      await run(
        "INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)",
        digest(token),
        account.id,
        Date.now() + 7 * 86400000,
      );
      jar.set("mitra", token, {
        httpOnly: true,
        sameSite: secureCookie ? "none" : "lax",
        secure: secureCookie,
        maxAge: 604800,
        path: "/",
      });
      if (/^\/kamar(?:\?|$)/.test(s("next"))) dest = s("next");
    } else {
      if (!u) throw Error("Masuk untuk melanjutkan.");
      await refresh();

      const userRole = String(u.role).toLowerCase();
      const file = f.get("file");
      let fileBuffer: Buffer | undefined;
      let mime = "";
      if (op === "proof" || op === "photo") {
        if (
          !(file instanceof File) ||
          file.size > 3 * 1024 * 1024 ||
          file.size < 12
        )
          throw Error("Pilih JPEG, PNG, atau PDF maksimal 3 MB.");
        fileBuffer = Buffer.from(await file.arrayBuffer());
        mime =
          fileBuffer.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
            ? "image/png"
            : fileBuffer.subarray(0, 3).toString("hex") === "ffd8ff"
              ? "image/jpeg"
              : fileBuffer.subarray(0, 5).toString() === "%PDF-"
                ? "application/pdf"
                : "";
        if (!mime) fail("Format berkas tidak didukung.");
      }

      const pidNum = Number(s("pid"));
      const preProp =
        Number.isInteger(pidNum) && pidNum > 0
          ? await one("SELECT * FROM properties WHERE id=?", pidNum)
          : undefined;
      const preManager = manages(u, preProp);

      let uploadedMedia:
        | { url: string | null; publicId: string | null; safeName: string }
        | undefined;
      let photoCategory = "kamar";

      if (op === "photo") {
        if (!preManager) fail("Akses ditolak.");
        if (!preProp) fail("Properti tidak ditemukan.");
        if (!mime.startsWith("image/"))
          fail("Pilih foto dalam format PNG atau JPEG.");
        req("alt");
        const allowedCategories = PHOTO_CATEGORIES.map(([k]) => k);
        const cat = s("category") || "kamar";
        if (!allowedCategories.includes(cat))
          fail("Pilih kategori foto yang valid.");
        photoCategory = cat;

        const existingCount = await one(
          "SELECT count(*) n FROM property_photos WHERE property_id=?",
          preProp.id,
        );
        if (Number(existingCount?.n ?? 0) >= 12)
          fail("Maksimal 12 foto per properti. Hapus foto lama terlebih dahulu.");

        if (hasCloudinary()) {
          const uploaded = await uploadToCloudinary(fileBuffer!, {
            folder: "muham-family-kost/properties",
            publicId: `property-${Number(preProp.id)}-${cat}-${randomBytes(6).toString("hex")}`,
            mime,
          });
          uploadedMedia = {
            url: uploaded.url,
            publicId: uploaded.publicId,
            safeName: "",
          };
        } else {
          uploadedMedia = { url: null, publicId: null, safeName: "" };
        }
      } else if (op === "proof") {
        const preBooking = await one(
          `SELECT b.*, r.property_id AS pid
           FROM bookings b
           JOIN rooms r ON r.id = b.room_id
           WHERE b.booking_code=?`,
          s("bid"),
        );
        if (
          !preBooking ||
          !preProp ||
          Number(preBooking.pid) !== Number(preProp.id) ||
          Number(preBooking.customer_id) !== Number(u.id) ||
          String(preBooking.status) !== "menunggu_bayar" ||
          Number(preBooking.payment_deadline) <= Date.now()
        )
          fail("Tenggat pembayaran berakhir atau akses ditolak.");

        const ext =
          mime === "image/png"
            ? "png"
            : mime === "image/jpeg"
              ? "jpg"
              : "pdf";
        const safeName = `${preBooking.booking_code}-${randomBytes(8).toString("hex")}.${ext}`;

        if (hasCloudinary()) {
          const publicId =
            mime === "application/pdf"
              ? safeName
              : safeName.replace(/\.[^.]+$/, "");
          const uploaded = await uploadToCloudinary(fileBuffer!, {
            folder: "muham-family-kost/proofs",
            publicId,
            mime,
          });
          uploadedMedia = {
            url: uploaded.url,
            publicId: uploaded.publicId,
            safeName,
          };
        } else {
          const root = path.resolve(proofsDir());
          mkdirSync(root, { recursive: true });
          const fullPath = path.resolve(root, safeName);
          if (!fullPath.startsWith(root + path.sep))
            fail("Jalur berkas tidak valid.");
          writeFileSync(fullPath, fileBuffer!);
          uploadedMedia = { url: null, publicId: null, safeName };
        }
      }

      await tx(async () => {
        const p =
          Number.isInteger(pidNum) && pidNum > 0
            ? await one("SELECT * FROM properties WHERE id=?", pidNum)
            : undefined;
        const manager = manages(u, p);
        const staff = () => {
          if (!manager) fail("Akses ditolak.");
        };
        const admin = () => {
          if (!hasAdminAccess(u)) fail("Akses ditolak.");
        };

        if (op === "photo") {
          staff();
          if (!p) fail("Properti tidak ditemukan.");
          if (!mime.startsWith("image/"))
            fail("Pilih foto dalam format PNG atau JPEG.");
          await run(
            `INSERT INTO property_photos(property_id,category,content,mime,alt,url,public_id,created_at)
             VALUES(?,?,?,?,?,?,?,?)`,
            p.id,
            photoCategory,
            uploadedMedia?.url ? Buffer.alloc(0) : fileBuffer!,
            mime,
            req("alt"),
            uploadedMedia?.url ?? null,
            uploadedMedia?.publicId ?? null,
            jakartaNow(),
          );
        } else if (op === "delete_photo") {
          staff();
          if (!p) fail("Properti tidak ditemukan.");
          const fid = n("fid", 1);
          await run(
            "DELETE FROM property_photos WHERE id=? AND property_id=?",
            fid,
            p.id,
          );
        } else if (op === "profile") {
          await run(
            "UPDATE users SET name=? WHERE id=?",
            req("name"),
            Number(u.id),
          );
        } else if (op === "apply_owner") {
          if (userRole !== "customer")
            fail("Hanya akun Customer yang dapat mengajukan akses Pemilik.");
          const existingPending = await one(
            "SELECT id FROM owner_applications WHERE user_id=? AND status='pending'",
            Number(u.id),
          );
          if (existingPending)
            fail("Pengajuan Anda sedang menunggu persetujuan Admin.");
          const fullName = req("full_name");
          const phone = req("phone");
          const idNumber = req("id_number");
          const propertyName = req("property_name");
          const propertyAddress = req("property_address");
          const notes = s("notes");
          if (phone.length < 8 || idNumber.length < 8)
            fail("Periksa nomor telepon dan nomor identitas (minimal 8 karakter).");

          const nowIso = jakartaNow();
          const maskedId = maskIdNumber(idNumber);
          const encryptedId = encryptSensitive(idNumber);
          await run(
            `INSERT INTO owner_applications(user_id,full_name,phone,id_number,id_number_masked,property_name,property_address,notes,status,created_at)
             VALUES(?,?,?,?,?,?,?,?,'pending',?)`,
            Number(u.id),
            fullName,
            phone,
            encryptedId,
            maskedId,
            propertyName,
            propertyAddress,
            notes,
            nowIso,
          );
          const admins = await all(
            "SELECT id FROM users WHERE role IN ('admin','pemilik')",
          );
          for (const a of admins) {
            await run(
              "INSERT INTO notifications(user_id,title,message,created_at) VALUES(?,?,?,?)",
              Number(a.id),
              "Pengajuan Pemilik baru",
              `${fullName} (${propertyName}) menunggu verifikasi pengelola`,
              nowIso,
            );
          }
        } else if (op === "approve_owner" || op === "reject_owner") {
          admin();
          const aid = n("aid", 1);
          const appRow = await one(
            "SELECT * FROM owner_applications WHERE id=? AND status='pending'",
            aid,
          );
          if (!appRow) fail("Pengajuan tidak ditemukan atau sudah diproses.");
          const nowIso = jakartaNow();
          if (op === "approve_owner") {
            await run(
              "UPDATE owner_applications SET status='approved', id_number='[DIHAPUS]', reviewed_by=?, reviewed_at=?, review_note=? WHERE id=?",
              Number(u.id),
              nowIso,
              s("reason"),
              aid,
            );
            await run(
              "UPDATE users SET role='pemilik' WHERE id=?",
              Number(appRow.user_id),
            );
            await run(
              "INSERT INTO booking_history(booking_id,event,actor_id,created_at) VALUES(NULL,?,?,?)",
              "Pengajuan Pemilik disetujui untuk akun " + appRow.user_id,
              Number(u.id),
              nowIso,
            );
            await run(
              "INSERT INTO notifications(user_id,title,message,created_at) VALUES(?,?,?,?)",
              Number(appRow.user_id),
              "Pengajuan Pemilik disetujui",
              `Akun Anda kini berperan sebagai Pemilik dengan akses pengelolaan penuh.`,
              nowIso,
            );
          } else {
            const reason = req("reason");
            await run(
              "UPDATE owner_applications SET status='rejected', id_number='[DIHAPUS]', reviewed_by=?, reviewed_at=?, review_note=? WHERE id=?",
              Number(u.id),
              nowIso,
              reason,
              aid,
            );
            await run(
              "INSERT INTO notifications(user_id,title,message,created_at) VALUES(?,?,?,?)",
              Number(appRow.user_id),
              "Pengajuan Pemilik ditolak",
              "Alasan: " + reason,
              nowIso,
            );
          }
        } else if (op === "purge_owner_id") {
          admin();
          const aid = n("aid", 1);
          await run(
            "UPDATE owner_applications SET id_number='[DIHAPUS]' WHERE id=?",
            aid,
          );
        } else if (op === "seen") {
          await run(
            "UPDATE notifications SET is_read=1 WHERE user_id=?",
            Number(u.id),
          );
        } else if (op === "role") {
          admin();
          const role = req("role").toLowerCase();
          if (
            !["customer", "pemilik", "admin"].includes(role) ||
            String(u.id) === s("uid")
          )
            fail("Peran tidak valid.");
          const targetId = n("uid", 1);
          const target = await one("SELECT id FROM users WHERE id=?", targetId);
          if (!target) fail("Pengguna tidak ditemukan.");
          await run("UPDATE users SET role=? WHERE id=?", role, targetId);
          await run(
            "INSERT INTO booking_history(booking_id,event,actor_id,created_at) VALUES(NULL,?,?,?)",
            "Peran akun " + targetId + " → " + role,
            Number(u.id),
            jakartaNow(),
          );
        } else if (op === "property") {
          if (p) staff();
          else admin();
          const ownerNum = hasAdminAccess(u) ? n("owner", 0) : Number(u.id);
          if (ownerNum > 0) {
            const ownerCheck = await one(
              "SELECT id FROM users WHERE id=? AND role IN ('pemilik','admin')",
              ownerNum,
            );
            if (!ownerCheck) fail("Pemilik tidak valid.");
          }
          const ownerNullable = await columnAllowsNull("properties", "owner_id");
          const owner =
            ownerNum > 0 ? ownerNum : ownerNullable ? null : 0;
          if (!["Kos", "Hotel", "Penginapan"].includes(req("kind")))
            fail("Pilih jenis properti yang valid.");
          const segment = s("segment") || "Kos Putra";
          if (!["Kos Putra", "Kos Putri", "Kos Campur", "Umum"].includes(segment))
            fail("Pilih kategori penghuni yang valid.");
          const rawMaps = s("maps_url");
          const mapsUrl = rawMaps ? safeHttpUrl(rawMaps) : "";
          if (rawMaps && !mapsUrl)
            fail("Tautan Google Maps harus diawali http:// atau https://.");
          const name = req("name");
          const kind = req("kind");
          const address = s("address");
          const description = s("description");
          const contact = s("contact_whatsapp");
          const bankInfo = s("bank_info");
          const paymentTerms =
            s("payment_terms") ||
            "Wajib pembayaran penuh 100% melalui transfer ke rekening resmi sebelum batas waktu 24 jam.";
          const facilities = req("facilities");
          const reminder = n("reminder");
          const published = s("published") === "on" ? 1 : 0;

          if (p) {
            await run(
              `UPDATE properties
               SET name=?, kind=?, segment=?, address=?, maps_url=?, description=?, contact_whatsapp=?, bank_info=?, payment_terms=?, owner_id=?, is_published=?, facilities=?, reminder_days=?
               WHERE id=?`,
              name,
              kind,
              segment,
              address,
              mapsUrl,
              description,
              contact,
              bankInfo,
              paymentTerms,
              owner,
              published,
              facilities,
              reminder,
              p.id,
            );
          } else {
            await run(
              `INSERT INTO properties(owner_id,name,kind,segment,address,maps_url,description,contact_whatsapp,bank_info,payment_terms,facilities,is_published,reminder_days,created_at)
               VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
              owner,
              name,
              kind,
              segment,
              address,
              mapsUrl,
              description,
              contact,
              bankInfo,
              paymentTerms,
              facilities,
              published,
              reminder,
              jakartaNow(),
            );
          }
        } else if (op === "type") {
          staff();
          if (!p) fail("Properti tidak ditemukan.");
          const unit = normalizeUnit(req("unit"));
          const name = req("name");
          const sizeInfo = req("size");
          const priceVal = n("price", 1);

          if (s("tid")) {
            const tid = n("tid", 1);
            const existing = await one(
              "SELECT * FROM room_types WHERE id=? AND property_id=?",
              tid,
              p.id,
            );
            if (!existing) fail("Tipe kamar tidak ditemukan.");
            await run(
              "UPDATE room_types SET name=?, size_info=?, price=?, billing_unit=? WHERE id=? AND property_id=?",
              name,
              sizeInfo,
              priceVal,
              unit,
              tid,
              p.id,
            );
            await run(
              "UPDATE rooms SET room_type=?, size_info=?, price=?, billing_unit=? WHERE property_id=? AND room_type=?",
              name,
              sizeInfo,
              priceVal,
              unit,
              p.id,
              String(existing.name),
            );
            await run(
              "UPDATE promos SET room_type=? WHERE property_id=? AND room_type=?",
              name,
              p.id,
              String(existing.name),
            );
          } else {
            await run(
              "INSERT INTO room_types(property_id,name,size_info,price,billing_unit) VALUES(?,?,?,?,?)",
              p.id,
              name,
              sizeInfo,
              priceVal,
              unit,
            );
          }
        } else if (op === "maintenance") {
          staff();
          if (!p) fail("Properti tidak ditemukan.");
          const r = await one(
            "SELECT * FROM rooms WHERE property_id=? AND id=?",
            p.id,
            n("rid", 1),
          );
          const start = req("start"),
            end = req("end");
          const avail = r
            ? await available(Number(p.id), String(r.room_type), start, end)
            : [];
          if (
            !r ||
            end <= start ||
            !avail.some((x) => Number(x.id) === Number(r.id))
          )
            fail("Periode bertabrakan atau kamar tidak siap.");
          await run(
            "INSERT INTO room_maintenance(room_id,start_date,end_date) VALUES(?,?,?)",
            r.id,
            start,
            end,
          );
        } else if (op === "room" || op === "promo") {
          staff();
          if (!p) fail("Properti tidak ditemukan.");
          const t = await one(
            "SELECT * FROM room_types WHERE property_id=? AND id=?",
            p.id,
            n("tid", 1),
          );
          if (!t) fail("Pilih tipe kamar.");

          if (op === "room") {
            const roomNum = req("num");
            const repairOn = s("repair") === "on";
            if (repairOn) {
              const activeOrder = await one(
                `SELECT b.id FROM bookings b
                 JOIN rooms r ON r.id = b.room_id
                 WHERE r.property_id=? AND r.room_number=?
                   AND b.status IN ('checkin','lunas','menunggu_bayar','menunggu_verifikasi')
                   AND b.end_date > ?
                 LIMIT 1`,
                p.id,
                roomNum,
                today(),
              );
              if (activeOrder) {
                fail(
                  "Kamar memiliki pesanan aktif. Jadwalkan perbaikan setelah masa sewa.",
                );
              }
            }
            const nextStatus = repairOn ? "perbaikan" : "tersedia";
            await run(
              `INSERT INTO rooms(property_id,room_number,room_type,price,billing_unit,status,size_info)
               VALUES(?,?,?,?,?,?,?)
               ON CONFLICT(property_id,room_number) DO UPDATE SET
                 room_type=excluded.room_type,
                 price=excluded.price,
                 billing_unit=excluded.billing_unit,
                 size_info=excluded.size_info,
                 status=CASE
                   WHEN excluded.status='perbaikan' THEN 'perbaikan'
                   WHEN rooms.status='dihuni' THEN 'dihuni'
                   ELSE 'tersedia'
                 END`,
              p.id,
              roomNum,
              t.name,
              t.price,
              t.billing_unit,
              nextStatus,
              t.size_info,
            );
          } else {
            const v = n("value", 1),
              k = req("kind");
            if (!["persen", "rupiah"].includes(k))
              fail("Jenis promo tidak valid.");
            if (req("start") > req("end") || (k === "persen" && v > 100))
              fail("Periksa periode dan nilai diskon.");
            await run(
              "INSERT INTO promos(property_id,room_type,kind,value,start_date,end_date) VALUES(?,?,?,?,?,?)",
              p.id,
              t.name,
              k,
              v,
              req("start"),
              req("end"),
            );
          }
        } else if (op === "book" || op === "migrate") {
          if (op === "migrate") staff();
          else if (!p?.is_published || userRole !== "customer")
            fail("Gunakan akun Customer dan properti aktif.");
          if (!p) fail("Properti tidak ditemukan.");

          const t = await one(
            "SELECT * FROM room_types WHERE property_id=? AND id=?",
            p.id,
            n("tid", 1),
          );
          if (!t) fail("Tipe kamar tidak tersedia.");

          const start = req("start"),
            len = n("length", 1),
            end =
              op === "migrate"
                ? req("end")
                : period(start, len, String(t.billing_unit));
          if (end <= start || (op === "book" && start < today()))
            fail("Periksa periode sewa.");

          const rid = n("rid", 1);
          const avail = await available(Number(p.id), String(t.name), start, end);
          if (!avail.some((r) => Number(r.id) === rid))
            fail("Kamar sudah dipesan. Pilih kamar lain.");

          const a = await price(
            {
              property_id: Number(p.id),
              name: String(t.name),
              price: Number(t.price),
            },
            len,
          );
          if (op === "book" && n("total") !== a.total)
            fail("Harga berubah. Muat ulang ringkasan.");

          const bookingCode = "KM-" + randomUUID().slice(0, 12);
          const status = op === "book" ? "menunggu_bayar" : "checkin";
          const custNullable = await columnAllowsNull("bookings", "customer_id");
          const uidVal =
            op === "book" ? Number(u.id) : custNullable ? null : 0;
          const residentName =
            op === "book" ? String(u.name) : req("resident");
          const deadline = Date.now() + 86400000;
          const createdDay = today();
          const nowIso = jakartaNow();

          const res = await run(
            `INSERT INTO bookings(
               booking_code,customer_id,room_id,resident_name,start_date,end_date,
               base_price,discount_amount,total_price,rate_snapshot,unit_snapshot,
               type_snapshot,status,payment_deadline,created_at
             ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            bookingCode,
            uidVal,
            rid,
            residentName,
            start,
            end,
            a.base,
            a.discount,
            a.total,
            t.price,
            t.billing_unit,
            t.name,
            status,
            deadline,
            createdDay,
          );
          const bookingId = Number(res.lastInsertRowid);

          if (op === "book") {
            await run(
              "INSERT INTO payments(booking_id,amount,status,created_at) VALUES(?,?,'pending',?)",
              bookingId,
              a.total,
              nowIso,
            );
          } else {
            await run("UPDATE rooms SET status='dihuni' WHERE id=?", rid);
            await run(
              "INSERT INTO payments(booking_id,amount,status,paid_date,notes,created_at) VALUES(?,?,'verified',?,'Migrasi penghuni lama',?)",
              bookingId,
              a.total,
              start,
              nowIso,
            );
            await run(
              `INSERT INTO stays(booking_id,room_id,resident_name,check_in_date,planned_end_date,status,created_at)
               VALUES(?,?,?,?,?,'active',?)`,
              bookingId,
              rid,
              residentName,
              start,
              end,
              nowIso,
            );
          }
          await event(
            {
              id: bookingId,
              booking_code: bookingCode,
              customer_id: uidVal,
              room_id: rid,
            },
            op === "book" ? "Pesanan dibuat" : "Penghuni lama dicatat",
            op === "book" ? "Menunggu pembayaran" : "Dihuni",
            Number(u.id),
          );
        } else {
          const b = await one(
            `SELECT b.*, r.property_id AS pid
             FROM bookings b
             JOIN rooms r ON r.id = b.room_id
             WHERE b.booking_code=?`,
            s("bid"),
          );
          if (
            !b ||
            !p ||
            Number(b.pid) !== Number(p.id) ||
            (!manager && Number(b.customer_id) !== Number(u.id))
          )
            fail("Akses ditolak.");

          let nextStatus = String(b.status);
          let title = "Pembaruan pesanan";
          let msg = "";
          const bookingRef = {
            id: Number(b.id),
            booking_code: String(b.booking_code),
            customer_id: b.customer_id ? Number(b.customer_id) : null,
            room_id: Number(b.room_id),
          };

          if (
            op === "proof" &&
            Number(b.customer_id) === Number(u.id) &&
            nextStatus === "menunggu_bayar" &&
            Number(b.payment_deadline) > Date.now()
          ) {
            await run(
              `INSERT INTO payment_proofs(booking_id,file_path,mime,uploaded_at,url,public_id,content)
               VALUES(?,?,?,?,?,?,?)`,
              b.id,
              uploadedMedia?.safeName ?? "",
              mime,
              jakartaNow(),
              uploadedMedia?.url ?? null,
              uploadedMedia?.publicId ?? null,
              null,
            );
            await run(
              "UPDATE payments SET status='submitted' WHERE booking_id=?",
              b.id,
            );
            nextStatus = "menunggu_verifikasi";
            title = "Bukti transfer diunggah";
            msg = "Menunggu verifikasi";
          } else if (
            op === "cancel" &&
            (["menunggu_bayar", "menunggu_verifikasi"].includes(nextStatus) ||
              (manager && nextStatus === "lunas"))
          ) {
            const reason = req("reason");
            const isPaid = Boolean(b.paid_date);
            let refundApproved = 0;
            let refundAmount = 0;
            let nextPaymentStatus = "cancelled";
            let nextRefundStatus = "none";

            if (isPaid) {
              const decision = s("refund_decision");
              const rawRefund = s("refund") ? n("refund", 0) : 0;
              if (decision === "none") {
                refundApproved = 0;
                refundAmount = 0;
              } else {
                if (rawRefund > Number(b.total_price))
                  fail("Pengembalian melebihi pembayaran.");
                if (decision === "approve" && rawRefund <= 0)
                  fail("Masukkan nominal pengembalian yang disetujui.");
                if (rawRefund > 0) {
                  refundApproved = 1;
                  refundAmount = rawRefund;
                  nextPaymentStatus = "refund_pending";
                  nextRefundStatus = "pending_transfer";
                }
              }
            }

            await run(
              "UPDATE bookings SET refund_amount=?, refund_date=NULL, rejection_reason=? WHERE id=?",
              refundAmount,
              reason,
              b.id,
            );
            await run(
              `UPDATE payments
               SET status = ?,
                   refund_approved = ?,
                   refund_amount = ?,
                   refund_status = ?,
                   refund_date = NULL,
                   refund_processed_by = NULL,
                   notes = ?
               WHERE booking_id = ?`,
              nextPaymentStatus,
              refundApproved,
              refundAmount,
              nextRefundStatus,
              reason,
              b.id,
            );
            nextStatus = "batal";
            title = "Pesanan dibatalkan";
            msg =
              refundApproved && refundAmount > 0
                ? `Dibatalkan · Pengembalian disetujui ${money(refundAmount)} (belum ditransfer) · ${reason}`
                : isPaid
                  ? `Dibatalkan · Tanpa pengembalian dana · ${reason}`
                  : `Dibatalkan · ${reason}`;
          } else if (op === "process_refund") {
            staff();
            if (nextStatus !== "batal")
              fail("Pengembalian dana hanya berlaku untuk pesanan yang dibatalkan.");
            const payRow = await one(
              "SELECT * FROM payments WHERE booking_id=?",
              b.id,
            );
            if (
              !payRow ||
              Number(payRow.refund_approved) !== 1 ||
              String(payRow.refund_status) !== "pending_transfer"
            )
              fail("Tidak ada pengembalian dana yang menunggu transfer.");
            const execDate = s("refund_date") || today();
            const parsedDate = new Date(execDate + "T00:00:00Z");
            if (
              !/^\d{4}-\d{2}-\d{2}$/.test(execDate) ||
              !Number.isFinite(+parsedDate) ||
              parsedDate.toISOString().slice(0, 10) !== execDate
            )
              fail("Tanggal transfer pengembalian tidak valid.");
            const actualRefund = s("refund")
              ? n("refund", 1)
              : Number(payRow.refund_amount);
            if (actualRefund > Number(b.total_price))
              fail("Nominal pengembalian melebihi pembayaran.");
            const transferNote = s("notes");

            await run(
              `UPDATE payments
               SET status='refunded',
                   refund_status='completed',
                   refund_amount=?,
                   refund_date=?,
                   refund_processed_by=?,
                   notes=CASE WHEN ? != '' THEN ? ELSE notes END
               WHERE booking_id=?`,
              actualRefund,
              execDate,
              Number(u.id),
              transferNote,
              transferNote,
              b.id,
            );
            await run(
              "UPDATE bookings SET refund_amount=?, refund_date=? WHERE id=?",
              actualRefund,
              execDate,
              b.id,
            );
            title = "Pengembalian dana selesai";
            msg = `Dana ${money(actualRefund)} ditransfer pada ${execDate} oleh ${String(u.name)}`;
          } else {
            staff();
            if (op === "approve" && nextStatus === "menunggu_verifikasi") {
              const nowIso = jakartaNow();
              const paidDay = today();
              await run(
                "UPDATE payment_proofs SET verified_by=?, verified_at=? WHERE booking_id=? AND verified_at IS NULL",
                Number(u.id),
                nowIso,
                b.id,
              );
              await run(
                "UPDATE bookings SET paid_date=?, rejection_reason=NULL WHERE id=?",
                paidDay,
                b.id,
              );
              await run(
                "UPDATE payments SET status='verified', paid_date=?, verified_by=?, verified_at=?, notes='' WHERE booking_id=?",
                paidDay,
                Number(u.id),
                nowIso,
                b.id,
              );
              nextStatus = "lunas";
              title = "Pembayaran diverifikasi";
              msg = "Terkonfirmasi";
            } else if (
              op === "reject" &&
              nextStatus === "menunggu_verifikasi"
            ) {
              const reason = req("reason");
              await run(
                "UPDATE bookings SET payment_deadline=?, rejection_reason=? WHERE id=?",
                Date.now() + n("hours", 1) * 3600000,
                reason,
                b.id,
              );
              await run(
                "UPDATE payments SET status='rejected', notes=? WHERE booking_id=?",
                reason,
                b.id,
              );
              nextStatus = "menunggu_bayar";
              title = "Bukti pembayaran ditolak";
              msg = "Menunggu pembayaran · " + reason;
            } else if (
              op === "in" &&
              nextStatus === "lunas" &&
              String(b.start_date) <= today() &&
              String(b.end_date) > today()
            ) {
              nextStatus = "checkin";
              await run("UPDATE rooms SET status='dihuni' WHERE id=?", b.room_id);
              await run(
                `INSERT OR IGNORE INTO stays(booking_id,room_id,resident_name,check_in_date,planned_end_date,status,created_at)
                 VALUES(?,?,?,?,?,'active',?)`,
                b.id,
                b.room_id,
                b.resident_name,
                today(),
                b.end_date,
                jakartaNow(),
              );
              title = "Check-in penghuni";
              msg = "Dihuni";
            } else if (op === "out" && nextStatus === "checkin") {
              nextStatus = "checkout";
              const nowIso = jakartaNow();
              await run(
                "UPDATE guest_logs SET check_out_time=? WHERE booking_id=? AND check_out_time IS NULL",
                nowIso,
                b.id,
              );
              await run(
                "UPDATE stays SET status='completed', check_out_date=? WHERE booking_id=? AND status='active'",
                today(),
                b.id,
              );
              await run(
                "UPDATE rooms SET status=? WHERE id=?",
                s("repair") === "on" ? "perbaikan" : "tersedia",
                b.room_id,
              );
              title = "Check-out penghuni";
              msg = "Selesai";
            } else if (op === "guest" && nextStatus === "checkin") {
              await run(
                "INSERT INTO guest_logs(booking_id,guest_name,check_in_time) VALUES(?,?,?)",
                b.id,
                req("name"),
                jakartaNow(),
              );
              return;
            } else if (op === "leave") {
              await run(
                "UPDATE guest_logs SET check_out_time=? WHERE id=? AND booking_id=? AND check_out_time IS NULL",
                jakartaNow(),
                n("gid", 1),
                b.id,
              );
              return;
            } else fail("Perubahan status tidak berlaku untuk pesanan ini.");
          }

          await run(
            "UPDATE bookings SET status=? WHERE id=?",
            nextStatus,
            b.id,
          );
          await event(bookingRef, title, msg, Number(u.id));
        }
      });

      if (s("tab") && /^\w+$/.test(s("tab"))) dest = "/akun?tab=" + s("tab");
    }
  } catch (e) {
    console.error("Form action failed:", e);
    const code =
      typeof e === "object" && e !== null && "code" in e
        ? String((e as { code?: unknown }).code)
        : "";
    const m = e instanceof Error ? e.message : "Permintaan gagal.";
    return {
      error:
        code.startsWith("SQLITE_CONSTRAINT_UNIQUE") ||
        m.includes("UNIQUE") ||
        m.includes("unique")
          ? "Email atau nomor sudah digunakan."
          : code.startsWith("SQLITE_CONSTRAINT") ||
              code.includes("CONSTRAINT") ||
              /constraint|SQLITE/i.test(m)
            ? "Data tidak dapat disimpan. Periksa isian."
            : m,
    };
  }
  redirect(dest);
}
