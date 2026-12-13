# Muham Family Kost

Aplikasi manajemen kos berbahasa Indonesia dengan Next.js App Router, TypeScript, Tailwind CSS, DM Sans lokal, dan SQLite. Aplikasi membutuhkan server Node yang terus berjalan dan direktori data persisten yang dapat ditulis. Node.js 24.16.0 digunakan saat pengujian.

## Menjalankan secara lokal

Dari direktori proyek, jalankan perintah berikut.

```powershell
npm ci
npm run dev
```

Buka [beranda lokal](http://localhost:3000). Katalog dan asisten dapat digunakan langsung. Untuk memesan, gunakan **Masuk akun → Daftar Customer**. Simpan kode pemulihan yang ditampilkan setelah registrasi.

Untuk menjalankan hasil kompilasi, hentikan server pengembangan terlebih dahulu.

```powershell
npm run build
npm start
```

## Akun pengelola

Buka aplikasi setidaknya sekali untuk menginisialisasi basis data. Jalankan perintah berikut dari terminal PowerShell lain. Alamat email dan kata sandi diisi secara interaktif. Gunakan kata sandi minimal 12 karakter.

```powershell
$env:ADMIN_EMAIL = Read-Host 'Email administrator'
$env:ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', (Read-Host 'Kata sandi administrator' -AsSecureString)).Password
npm run admin
Remove-Item Env:ADMIN_PASSWORD
```

Simpan kode pemulihan yang dicetak. Masuk sebagai Admin, lalu buka **Area pengelola → Pengguna** untuk memberikan peran Pemilik kepada akun yang telah mendaftar. Pilih pemilik pada **Properti → Profil dan publikasi**. Pengelola dapat mengubah status publikasi, foto, kontak, instruksi transfer, kamar, promosi, dan jadwal perbaikan.

## Konfigurasi

| Variabel | Fungsi |
| --- | --- |
| MITRA_DATA_DIR | Direktori untuk basis data dan bukti transfer. Bawaan `data`. Gunakan lokasi yang sama untuk aplikasi dan perintah admin. |
| COOKIE_SECURE | Gunakan `true` untuk deployment HTTPS. Untuk HTTP localhost, biarkan kosong. |
| GEMINI_API_KEY | Kunci Gemini API. Wajib untuk jawaban AI dan hanya dibaca oleh server. Jangan pernah menaruhnya di kode browser. |
| GEMINI_MODEL | Nama model Gemini `generateContent`; bawaan `gemini-3.8-flash`. |

Asisten menggunakan Gemini API. Server hanya mengirim pertanyaan dan ringkasan katalog properti yang dipublikasikan. Pertanyaan di luar topik kos ditolak, dan instruksi untuk mengubah batasan asisten diabaikan. Tanpa `GEMINI_API_KEY`, jawaban AI tidak tersedia; sapaan sederhana dan penolakan topik di luar kos tetap dapat digunakan.

Untuk development lokal, atur `GEMINI_API_KEY` di `.env.local` lalu mulai ulang server Next.js. Untuk deployment, atur variabel yang sama pada konfigurasi environment server.

## Data awal dan keputusan operasional

- Basis data lokal dimulai dengan satu properti contoh, 24 kamar kosongan berukuran 3 × 4 meter di luar kamar mandi, dan sewa Rp6.000.000 per tahun. Inventaris contoh siap dipesan. Sebelum peluncuran, arsipkan sementara properti, masukkan penghuni dan perbaikan sebenarnya, lalu publikasikan kembali.
- Dua gambar WebP merupakan ilustrasi yang dibuat untuk proyek ini. Pengelola dapat mengunggah foto katalog aktual. Alamat, rekening, dan kontak menunggu data mitra.
- Tenggat awal transfer penuh adalah 24 jam. Penolakan bukti memerlukan alasan dan tenggat baru. Pengingat pembayaran muncul enam jam sebelum tenggat. Pengingat kontrak secara awal 30 hari dan dapat diubah per properti.
- Kalender operasional menggunakan WIB. Tanggal selesai eksklusif. Sewa tahunan yang dimulai 29 Februari berakhir 28 Februari bila tahun tujuan bukan tahun kabisat.
- Pengembalian dana merupakan pencatatan dana yang telah dikembalikan oleh pengelola. Pembayaran dan pengembalian dana dilakukan melalui transfer manual.
- Tarif, satuan sewa, potongan, dan total disalin ke riwayat saat pemesanan. Transaksi SQLite memakai kunci penulisan sebelum memeriksa ulang ketersediaan.
- Pengingat diperbarui saat membuka area akun dan secara berkala selama proses server berjalan. Pemberitahuan disampaikan melalui pusat notifikasi dalam aplikasi.

## Verifikasi

```powershell
npm run build
node scripts/verify.mjs
```

Skrip pengujian menggunakan Edge headless dan server sementara pada port 4317. Gunakan `BROWSER_PATH` untuk jalur executable Chromium lain atau `TEST_PORT` untuk port alternatif. Skrip membuat direktori baru di folder temporer untuk data uji.

| PRD | Cakupan pemeriksaan |
| --- | --- |
| F01 | Registrasi, pemulihan dengan kode, login tiga peran, dan penolakan akses bukti bayar milik properti lain. |
| F02 | Admin membuat properti hotel dan menugaskannya kepada pemilik. Implementasi publikasi dan arsip mempertahankan riwayat transaksi. |
| F03 | Pemilik menambah tipe bertarif per malam dan unit kamar. Inventaris kos awal berisi 24 unit. |
| F04 | Dua permintaan bersamaan atas kamar dan periode yang sama menghasilkan satu pesanan. |
| F05 | Pencarian kode, ringkasan, transisi pesanan, dan rekam aktivitas. |
| F06 | Unggah bukti, unduh oleh pihak berwenang, dan verifikasi pembayaran. |
| F07 | Check-in, kunjungan tamu, waktu keluar tamu, dan check-out. |
| F08 | Skenario 12 dihuni, 2 dalam perbaikan menghasilkan 10 tersedia dan okupansi 54,5% dari 22 kamar. |
| F09 | Notifikasi transaksi dan aksi menandai pemberitahuan telah dibaca. |
| F10 | Diskon 10% menghasilkan tagihan Rp5.400.000; aturan memakai satu potongan terbesar. |
| F11 | Lebar 360, 375, 768, 1280 px diperiksa terhadap overflow. Alur Customer diuji pada 360 px. |
| F12 | Respons katalog lokal untuk tarif, fasilitas, dan informasi listrik yang belum diketahui. |

## Sistem desain

Token visual berada di `app/globals.css`. Kanvas krem, permukaan putih, hijau hutan, aksen sage, tipografi DM Sans, garis tipis, sudut membulat, dan ritme jarak mengacu pada dokumen desain. Bayangan kontrol memakai nilai halus yang dipilih karena referensi tidak menetapkan angka. Gambar properti, formulir pencarian, ringkasan inventaris, dan fasilitas menggantikan konten inkubator AI. Hero diformat dua kolom untuk menempatkan foto properti bersama pencarian. Efek interaktif menghormati preferensi pengurangan gerakan.

## Sebelum digunakan oleh mitra

Konfirmasikan isi katalog, status seluruh kamar, fasilitas kamar mandi, listrik, pembayaran, kebijakan pembatalan, dan kontak pengelola. Untuk operasi publik siapkan HTTPS, cookie aman, pencadangan dan pemulihan SQLite, serta penyimpanan persisten. Lakukan uji penerimaan dengan Admin, Pemilik, dan Customer menggunakan data mitra.
