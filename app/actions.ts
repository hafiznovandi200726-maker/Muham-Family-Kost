"use server";
import { randomBytes, randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  one,
  run,
  tx,
  user,
  digest,
  hash,
  matches,
  period,
  available,
  price,
  manages,
  today,
  refresh,
  event,
  Row,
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
  const fail = (msg: string): never => {
    throw Error(msg);
  };
  const op = s("op");
  let dest = "/akun";
  try {
    const jar = await cookies();
    const u = await user();
    if (op === "logout") {
      run(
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
      const limit = one("SELECT * FROM attempts WHERE key=?", attemptKey);
      if (
        limit &&
        Number(limit.since) > Date.now() - 900000 &&
        Number(limit.count) >= 12
      )
        fail("Terlalu banyak percobaan. Coba kembali dalam 15 menit.");
      run("DELETE FROM attempts WHERE since<?", Date.now() - 900000);
      run(
        "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1",
        attemptKey,
        Date.now(),
      );
      const account = one("SELECT * FROM users WHERE email=?", email);
      if (op === "register") {
        if (pass.length < 10) fail("Gunakan minimal 10 karakter.");
        const code = randomBytes(16).toString("hex");
        run(
          "INSERT INTO users(name,email,hash,role,recovery) VALUES(?,?,?,?,?)",
          req("name"),
          email,
          hash(pass),
          "Customer",
          digest(code),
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
          account.recovery !== digest(req("code")) ||
          pass.length < 10
        )
          fail("Kode tidak cocok atau kata sandi kurang dari 10 karakter.");
        const code = randomBytes(16).toString("hex");
        tx(() => {
          run(
            "UPDATE users SET hash=?,recovery=? WHERE id=?",
            hash(pass),
            digest(code),
            account.id,
          );
          run("DELETE FROM sessions WHERE uid=?", account.id);
        });
        return {
          success: "Kata sandi diperbarui. Simpan kode pemulihan baru: " + code,
        };
      }
      if (!account || !matches(pass, String(account.hash)))
        fail("Email atau kata sandi salah.");
      run("DELETE FROM attempts WHERE key=?", attemptKey);
      const token = randomBytes(32).toString("hex");
      run(
        "INSERT INTO sessions VALUES(?,?,?)",
        digest(token),
        account.id,
        Date.now() + 7 * 86400000,
      );
      jar.set("mitra", token, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.COOKIE_SECURE === "true",
        maxAge: 604800,
        path: "/",
      });
      if (/^\/kamar(?:\?|$)/.test(s("next"))) dest = s("next");
    } else {
      if (!u) throw Error("Masuk untuk melanjutkan.");
      refresh();
      const file = f.get("file");
      let proof: Buffer | undefined;
      let mime = "";
      if (op === "proof" || op === "photo") {
        if (
          !(file instanceof File) ||
          file.size > 3 * 1024 * 1024 ||
          file.size < 12
        )
          throw Error("Pilih JPEG, PNG, atau PDF maksimal 3 MB.");
        proof = Buffer.from(await file.arrayBuffer());
        mime =
          proof.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
            ? "image/png"
            : proof.subarray(0, 3).toString("hex") === "ffd8ff"
              ? "image/jpeg"
              : proof.subarray(0, 5).toString() === "%PDF-"
                ? "application/pdf"
                : "";
        if (!mime) fail("Format berkas tidak didukung.");
      }
      tx(() => {
        const p = one("SELECT * FROM props WHERE id=?", s("pid"));
        const manager = manages(u, p);
        const staff = () => {
          if (!manager) fail("Akses ditolak.");
        };
        const admin = () => {
          if (u.role !== "Admin") fail("Akses ditolak.");
        };
        if (op === "photo") {
          staff();
          if (!mime.startsWith("image/"))
            fail("Pilih foto dalam format PNG atau JPEG.");
          run(
            "INSERT OR REPLACE INTO photos VALUES(?,?,?,?)",
            p.id,
            proof!,
            mime,
            req("alt"),
          );
        } else if (op === "profile")
          run("UPDATE users SET name=? WHERE id=?", req("name"), u.id);
        else if (op === "seen")
          run("UPDATE notices SET seen=1 WHERE uid=?", u.id);
        else if (op === "role") {
          admin();
          const role = req("role");
          if (
            !["Customer", "Pemilik", "Admin"].includes(role) ||
            String(u.id) === s("uid")
          )
            fail("Peran tidak valid.");
          run("UPDATE users SET role=? WHERE id=?", role, n("uid"));
          run(
            "INSERT INTO history(event,actor,at) VALUES(?,?,?)",
            "Peran akun " + s("uid") + " → " + role,
            u.id,
            new Date().toISOString(),
          );
        } else if (op === "property") {
          if (p) staff();
          else if (!["Admin", "Pemilik"].includes(String(u.role)))
            fail("Akses ditolak.");
          const owner = u.role === "Admin" ? n("owner") : u.id;
          if (
            owner &&
            !one(
              "SELECT id FROM users WHERE id=? AND role IN ('Pemilik','Admin')",
              owner,
            )
          )
            fail("Pemilik tidak valid.");
          if (!["Kos", "Hotel", "Penginapan"].includes(req("kind")))
            fail("Pilih jenis properti yang valid.");
          const vals = [
            req("name"),
            req("kind"),
            s("location"),
            s("contact"),
            owner,
            s("published") === "on" ? 1 : 0,
            req("facilities"),
            n("reminder"),
          ];
          if (p)
            run(
              "UPDATE props SET name=?,kind=?,location=?,contact=?,owner=?,published=?,facilities=?,reminder=? WHERE id=?",
              ...vals,
              p.id,
            );
          else
            run(
              "INSERT INTO props(name,kind,location,contact,owner,published,facilities,reminder) VALUES(?,?,?,?,?,?,?,?)",
              ...vals,
            );
        } else if (op === "type") {
          staff();
          const unit = req("unit");
          if (!["tahun", "malam"].includes(unit)) fail("Satuan tidak valid.");
          if (s("tid"))
            run(
              "UPDATE types SET name=?,size=?,price=?,unit=? WHERE pid=? AND id=?",
              req("name"),
              req("size"),
              n("price", 1),
              unit,
              p.id,
              n("tid"),
            );
          else
            run(
              "INSERT INTO types(pid,name,size,price,unit) VALUES(?,?,?,?,?)",
              p.id,
              req("name"),
              req("size"),
              n("price", 1),
              unit,
            );
        } else if (op === "maintenance") {
          staff();
          const r = one(
            "SELECT * FROM rooms WHERE pid=? AND id=?",
            p.id,
            n("rid"),
          );
          const start = req("start"),
            end = req("end");
          if (
            !r ||
            end <= start ||
            !available(Number(r.tid), start, end).some((x) => x.id === r.id)
          )
            fail("Periode bertabrakan atau kamar tidak siap.");
          run(
            "INSERT INTO maintenance(rid,start,end) VALUES(?,?,?)",
            r.id,
            start,
            end,
          );
        } else if (op === "room" || op === "promo") {
          staff();
          const t = one(
            "SELECT * FROM types WHERE pid=? AND id=?",
            p.id,
            n("tid"),
          );
          if (!t) fail("Pilih tipe kamar.");
          if (op === "room") {
            if (
              s("repair") === "on" &&
              one(
                "SELECT b.id FROM bookings b JOIN rooms r ON r.id=b.rid WHERE r.pid=? AND r.num=? AND b.status IN ('Dihuni','Terkonfirmasi','Menunggu pembayaran','Menunggu verifikasi') AND b.end>?",
                p.id,
                req("num"),
                today(),
              )
            )
              fail(
                "Kamar memiliki pesanan aktif. Jadwalkan perbaikan setelah masa sewa.",
              );
            run(
              "INSERT INTO rooms(tid,num,repair,pid) VALUES(?,?,?,?) ON CONFLICT(pid,num) DO UPDATE SET repair=excluded.repair,tid=excluded.tid",
              t.id,
              req("num"),
              s("repair") === "on" ? 1 : 0,
              p.id,
            );
          } else {
            const v = n("value", 1),
              k = req("kind");
            if (s("start") > s("end") || (k === "persen" && v > 100))
              fail("Periksa periode dan nilai diskon.");
            run(
              "INSERT INTO promos(tid,kind,value,start,end) VALUES(?,?,?,?,?)",
              t.id,
              k,
              v,
              req("start"),
              req("end"),
            );
          }
        } else if (op === "book" || op === "migrate") {
          if (op === "migrate") staff();
          else if (!p?.published || u.role !== "Customer")
            fail("Gunakan akun Customer dan properti aktif.");
          const t = one(
            "SELECT * FROM types WHERE pid=? AND id=?",
            p.id,
            n("tid"),
          );
          if (!t) fail("Tipe kamar tidak tersedia.");
          const start = req("start"),
            len = n("length", 1),
            end =
              op === "migrate"
                ? req("end")
                : period(start, len, String(t.unit));
          if (end <= start || (op === "book" && start < today()))
            fail("Periksa periode sewa.");
          const rid = n("rid");
          if (!available(Number(t.id), start, end).some((r) => r.id === rid))
            fail("Kamar sudah dipesan. Pilih kamar lain.");
          const a = price(t, len);
          if (op === "book" && n("total") !== a.total)
            fail("Harga berubah. Muat ulang ringkasan.");
          const id = "KM-" + randomUUID().slice(0, 12);
          const status = op === "book" ? "Menunggu pembayaran" : "Dihuni";
          run(
            "INSERT INTO bookings(id,uid,rid,start,end,base,discount,total,status,deadline,created,resident) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
            id,
            op === "book" ? u.id : 0,
            rid,
            start,
            end,
            a.base,
            a.discount,
            a.total,
            status,
            Date.now() + 86400000,
            today(),
            op === "book" ? u.name : req("resident"),
          );
          run(
            "INSERT INTO snapshots VALUES(?,?,?,?)",
            id,
            t.price,
            t.unit,
            t.name,
          );
          if (op === "migrate")
            run("INSERT INTO stays VALUES(?,?,NULL)", id, start);
          event(
            { id, uid: op === "book" ? u.id : 0, rid },
            status,
            Number(u.id),
          );
        } else {
          const b = one(
            "SELECT b.id,b.uid,b.status,b.rid,b.start,b.end,b.total,b.paid,r.pid FROM bookings b JOIN rooms r ON r.id=b.rid WHERE b.id=?",
            s("bid"),
          );
          if (!b || !p || b.pid !== p.id || (!manager && b.uid !== u.id))
            fail("Akses ditolak.");
          let status = String(b.status);
          let msg = "";
          if (
            op === "proof" &&
            b.uid === u.id &&
            status === "Menunggu pembayaran"
          ) {
            run(
              "UPDATE bookings SET proof=?,mime=? WHERE id=?",
              proof!,
              mime,
              b.id,
            );
            status = "Menunggu verifikasi";
          } else if (
            op === "cancel" &&
            (["Menunggu pembayaran", "Menunggu verifikasi"].includes(status) ||
              (manager && status === "Terkonfirmasi"))
          ) {
            const refund = b.paid ? n("refund") : 0;
            if (refund > Number(b.total))
              fail("Pengembalian melebihi pembayaran.");
            msg = req("reason");
            if (b.paid)
              run("INSERT INTO refunds VALUES(?,?,?)", b.id, refund, today());
            run("UPDATE bookings SET refund=? WHERE id=?", refund, b.id);
            status = "Dibatalkan";
          } else {
            staff();
            if (op === "approve" && status === "Menunggu verifikasi") {
              run("UPDATE bookings SET paid=? WHERE id=?", today(), b.id);
              status = "Terkonfirmasi";
            } else if (op === "reject" && status === "Menunggu verifikasi") {
              msg = req("reason");
              run(
                "UPDATE bookings SET deadline=? WHERE id=?",
                Date.now() + n("hours", 1) * 3600000,
                b.id,
              );
              status = "Menunggu pembayaran";
            } else if (
              op === "in" &&
              status === "Terkonfirmasi" &&
              b.start <= today() &&
              b.end > today()
            ) {
              status = "Dihuni";
              run("INSERT INTO stays VALUES(?,?,NULL)", b.id, today());
            } else if (op === "out" && status === "Dihuni") {
              status = "Selesai";
              run("UPDATE stays SET departure=? WHERE bid=?", today(), b.id);
              run(
                "UPDATE guests SET departure=? WHERE bid=? AND departure IS NULL",
                new Date().toISOString(),
                b.id,
              );
              run(
                "UPDATE rooms SET repair=? WHERE id=?",
                s("repair") === "on" ? 1 : 0,
                b.rid,
              );
            } else if (op === "guest" && status === "Dihuni") {
              run(
                "INSERT INTO guests(bid,name,arrival) VALUES(?,?,?)",
                b.id,
                req("name"),
                new Date().toISOString(),
              );
              return;
            } else if (op === "leave") {
              run(
                "UPDATE guests SET departure=? WHERE id=? AND bid=? AND departure IS NULL",
                new Date().toISOString(),
                n("gid"),
                b.id,
              );
              return;
            } else fail("Perubahan status tidak berlaku untuk pesanan ini.");
          }
          run("UPDATE bookings SET status=? WHERE id=?", status, b.id);
          event(b, status + (msg ? " · " + msg : ""), Number(u.id));
        }
      });
      if (s("tab") && /^\w+$/.test(s("tab"))) dest = "/akun?tab=" + s("tab");
    }
  } catch (e) {
    const m = e instanceof Error ? e.message : "Permintaan gagal.";
    return {
      error: m.includes("UNIQUE")
        ? "Email atau nomor sudah digunakan."
        : /SQLITE|constraint/i.test(m)
          ? "Data tidak dapat disimpan. Periksa isian."
          : m,
    };
  }
  redirect(dest);
}
