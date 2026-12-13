"use server";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { hasCloudinary, uploadToCloudinary } from "@/lib/cloudinary";
import {
  all,
  available,
  digest,
  event,
  hash,
  initDb,
  jakartaNow,
  manages,
  matches,
  normalizeUnit,
  one,
  period,
  price,
  proofsDir,
  refresh,
  run,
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
      jar.delete("mitra");
      dest = "/";
    } else if (["login", "register", "recover"].includes(op)) {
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

      const account = await one("SELECT * FROM users WHERE email=?", email);

      if (op === "register") {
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

      if (op === "photo") {
        if (!preManager) fail("Akses ditolak.");
        if (!preProp) fail("Properti tidak ditemukan.");
        if (!mime.startsWith("image/"))
          fail("Pilih foto dalam format PNG atau JPEG.");
        req("alt");
        if (hasCloudinary()) {
          const uploaded = await uploadToCloudinary(fileBuffer!, {
            folder: "muham-family-kost/properties",
            publicId: `property-${Number(preProp.id)}`,
            mime,
            overwrite: true,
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
          String(preBooking.status) !== "menunggu_bayar"
        )
          fail("Akses ditolak.");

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
          if (userRole !== "admin") fail("Akses ditolak.");
        };

        if (op === "photo") {
          staff();
          if (!p) fail("Properti tidak ditemukan.");
          if (!mime.startsWith("image/"))
            fail("Pilih foto dalam format PNG atau JPEG.");
          await run(
            `INSERT INTO property_photos(property_id,content,mime,alt,url,public_id) VALUES(?,?,?,?,?,?)
             ON CONFLICT(property_id) DO UPDATE SET
               content=excluded.content,
               mime=excluded.mime,
               alt=excluded.alt,
               url=excluded.url,
               public_id=excluded.public_id`,
            p.id,
            uploadedMedia?.url ? Buffer.alloc(0) : fileBuffer!,
            mime,
            req("alt"),
            uploadedMedia?.url ?? null,
            uploadedMedia?.publicId ?? null,
          );
        } else if (op === "profile") {
          await run(
            "UPDATE users SET name=? WHERE id=?",
            req("name"),
            Number(u.id),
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
          else if (!["admin", "pemilik"].includes(userRole))
            fail("Akses ditolak.");
          const owner = userRole === "admin" ? n("owner") : Number(u.id);
          if (owner) {
            const ownerCheck = await one(
              "SELECT id FROM users WHERE id=? AND role IN ('pemilik','admin')",
              owner,
            );
            if (!ownerCheck) fail("Pemilik tidak valid.");
          }
          if (!["Kos", "Hotel", "Penginapan"].includes(req("kind")))
            fail("Pilih jenis properti yang valid.");
          const name = req("name");
          const kind = req("kind");
          const address = s("address");
          const description = s("description");
          const contact = s("contact_whatsapp");
          const bankInfo = s("bank_info");
          const facilities = req("facilities");
          const reminder = n("reminder");
          const published = s("published") === "on" ? 1 : 0;

          if (p) {
            await run(
              `UPDATE properties
               SET name=?, kind=?, address=?, description=?, contact_whatsapp=?, bank_info=?, owner_id=?, is_published=?, facilities=?, reminder_days=?
               WHERE id=?`,
              name,
              kind,
              address,
              description,
              contact,
              bankInfo,
              owner,
              published,
              facilities,
              reminder,
              p.id,
            );
          } else {
            await run(
              `INSERT INTO properties(owner_id,name,kind,address,description,contact_whatsapp,bank_info,facilities,is_published,reminder_days,created_at)
               VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
              owner,
              name,
              kind,
              address,
              description,
              contact,
              bankInfo,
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
          const uidVal = op === "book" ? Number(u.id) : 0;
          const residentName =
            op === "book" ? String(u.name) : req("resident");
          const deadline = Date.now() + 86400000;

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
            today(),
          );
          if (op === "migrate") {
            await run("UPDATE rooms SET status='dihuni' WHERE id=?", rid);
          }
          await event(
            {
              id: Number(res.lastInsertRowid),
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
            customer_id: Number(b.customer_id),
            room_id: Number(b.room_id),
          };

          if (
            op === "proof" &&
            Number(b.customer_id) === Number(u.id) &&
            nextStatus === "menunggu_bayar"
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
            nextStatus = "menunggu_verifikasi";
            title = "Bukti transfer diunggah";
            msg = "Menunggu verifikasi";
          } else if (
            op === "cancel" &&
            (["menunggu_bayar", "menunggu_verifikasi"].includes(nextStatus) ||
              (manager && nextStatus === "lunas"))
          ) {
            const refund = b.paid_date ? n("refund") : 0;
            if (refund > Number(b.total_price))
              fail("Pengembalian melebihi pembayaran.");
            const reason = req("reason");
            await run(
              "UPDATE bookings SET refund_amount=?, refund_date=?, rejection_reason=? WHERE id=?",
              refund,
              b.paid_date ? today() : null,
              reason,
              b.id,
            );
            nextStatus = "batal";
            title = "Pesanan dibatalkan";
            msg = "Dibatalkan · " + reason;
          } else {
            staff();
            if (op === "approve" && nextStatus === "menunggu_verifikasi") {
              const nowIso = jakartaNow();
              await run(
                "UPDATE payment_proofs SET verified_by=?, verified_at=? WHERE booking_id=? AND verified_at IS NULL",
                Number(u.id),
                nowIso,
                b.id,
              );
              await run(
                "UPDATE bookings SET paid_date=?, rejection_reason=NULL WHERE id=?",
                today(),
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
              title = "Check-in penghuni";
              msg = "Dihuni";
            } else if (op === "out" && nextStatus === "checkin") {
              nextStatus = "checkout";
              await run(
                "UPDATE guest_logs SET check_out_time=? WHERE booking_id=? AND check_out_time IS NULL",
                jakartaNow(),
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
