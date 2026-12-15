# Muham Family Kost

Aplikasi manajemen kos berbahasa Indonesia dengan Next.js App Router, TypeScript, Tailwind CSS, DM Sans lokal, Turso (`@libsql/client`), dan Cloudinary. Aplikasi siap di-deploy ke Vercel dengan penyimpanan data dan media permanen di cloud.

## Menjalankan secara lokal

Dari direktori proyek, jalankan perintah berikut.

```powershell
npm ci
npm run dev
```

Buka [beranda lokal](http://localhost:3000). Jika `TURSO_DATABASE_URL` belum diisi, aplikasi otomatis memakai basis data SQLite lokal di folder `data/`. Untuk memesan, gunakan **Masuk akun → Daftar Customer**. Simpan kode pemulihan yang ditampilkan setelah registrasi.

Untuk menjalankan hasil kompilasi, hentikan server pengembangan terlebih dahulu.

```powershell
npm run build
npm start
```

## Akun pengelola & Pengajuan Pemilik

Buka aplikasi setidaknya sekali (atau jalankan terhadap Turso) untuk menginisialisasi basis data, lalu buat akun Admin pertama:

```powershell
$env:ADMIN_EMAIL = Read-Host 'Email administrator'
$env:ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', (Read-Host 'Kata sandi administrator' -AsSecureString)).Password
npm run admin
Remove-Item Env:ADMIN_PASSWORD
```

Simpan kode pemulihan yang dicetak. Pengguna baru yang mendaftar melalui `/masuk?mode=daftar` otomatis berstatus **Customer** dan dapat mengajukan permohonan menjadi **Pemilik** (disertai identitas terenkripsi dan info properti) dari **Area akun → Profil**. Setelah disetujui atau diberi peran **Pemilik** oleh **Admin** di **Area pengelola → Pengguna**, akun **Pemilik** memperoleh hak akses pengelolaan penuh yang sama seperti **Admin**.

Halaman utama memuat data properti aktif, jumlah kamar, dan galeri foto dari basis data secara dinamis (dengan foto bawaan sebagai tampilan awal sebelum foto diunggah di **Area pengelola**).

## Konfigurasi (Turso, Cloudinary, Vercel)

| Variabel | Fungsi |
| --- | --- |
| `TURSO_DATABASE_URL` | URL database Turso (`libsql://...`). Jika kosong, memakai SQLite lokal di `MITRA_DATA_DIR`. |
| `TURSO_AUTH_TOKEN` | Token autentikasi database Turso. |
| `CLOUDINARY_CLOUD_NAME` | Nama cloud akun Cloudinary untuk menyimpan foto properti dan bukti transfer. |
| `CLOUDINARY_API_KEY` | API key akun Cloudinary. |
| `CLOUDINARY_API_SECRET` | API secret akun Cloudinary. |
| `DATA_ENCRYPTION_KEY` | Kunci enkripsi AES-256-GCM untuk nomor identitas pengajuan Pemilik sebelum diverifikasi. |
| `CRON_SECRET` | Token otorisasi `Bearer` untuk endpoint terjadwal `/api/cron/refresh` di Vercel Cron. |
| `MITRA_DATA_DIR` | Direktori fallback lokal bila `TURSO_DATABASE_URL` tidak diisi (bawaan `./data`). |
| `COOKIE_SECURE` | Set `true` untuk HTTPS; secara otomatis mendeteksi header `x-forwarded-proto` di Vercel. |

Contoh konfigurasi tersedia di `.env.example`. Jangan pernah meng-commit `.env.local` atau kunci rahasia ke GitHub. Untuk lingkungan serverless Vercel, pembaruan tenggat otomatis dan pembersihan retensi identitas dijadwalkan melalui `vercel.json` (`/api/cron/refresh`) sebagai pendamping pembaruan saat permintaan masuk.

## Verifikasi

```powershell
npm run build
npm run verify
```

Skrip `verify.mjs` selalu membuat direktori database sementara yang terisolasi di folder temporer sistem (mengosongkan `TURSO_DATABASE_URL` dan kredensial Cloudinary di proses uji) sehingga **tidak pernah menyentuh database produksi**.
