# PRD Website Manajemen Muham Family Kost

**Status dokumen** — Draf untuk pembahasan dengan pemilik kos.

## 1. Tujuan produk

Calon penghuni dapat memeriksa harga, fasilitas, dan ketersediaan kamar sebelum memesan secara online. Pengelola dapat menelusuri siapa yang menempati setiap kamar, transaksi yang sudah dibayar, dan kontrak yang akan berakhir. Pemilik dapat memantau okupansi serta penerimaan properti yang dikelolanya.

## 2. Profil properti perdana

| Atribut | Informasi dari mitra |
| --- | --- |
| Jenis properti | Kos |
| Jumlah kamar | 24 kamar |
| Tipe awal | Kamar kosongan |
| Ukuran | 3 × 4 meter (12 m²), di luar luas kamar mandi |
| Harga dasar | Rp6.000.000 per kamar per tahun |
| Termasuk dalam sewa | Air, biaya kebersihan, perbaikan kamar, keamanan, dan CCTV |

Jumlah 24 merupakan inventaris fisik. Sebelum membuka pemesanan, pemilik perlu mencatat kamar yang sudah dihuni dan kamar yang sedang diperbaiki. Status kamar mandi dan biaya listrik masih perlu dikonfirmasi sebelum dicantumkan di katalog.

## 3. Pengguna dan hak akses

| Aktivitas | Admin | Pemilik | Customer |
| --- | --- | --- | --- |
| Masuk dan mengelola profil | Akun sendiri | Akun sendiri | Daftar mandiri dan kelola akun sendiri |
| Mengelola akun dan peran | Semua akun dan penugasan properti | Profil sendiri | Profil sendiri |
| Mengelola properti, kamar, tarif, dan diskon | Semua properti | Properti yang ditugaskan | Melihat katalog yang dipublikasikan |
| Mengelola pesanan dan pembayaran | Semua transaksi | Transaksi propertinya, termasuk verifikasi pembayaran | Memesan, mengirim bukti bayar, melihat status dan riwayat sendiri |
| Mengelola penghuni dan tamu | Semua properti | Properti yang ditugaskan | Melihat informasi masa tinggal sendiri |
| Melihat laporan | Lintas properti | Properti yang ditugaskan | Riwayat transaksi sendiri |

Pengunjung dapat menggunakan katalog dan chatbot sebelum masuk. Sistem meminta pengguna masuk saat melanjutkan pemesanan. Pendaftaran publik menghasilkan akun Customer. Pemeriksaan peran dan kepemilikan data berlaku di server untuk setiap permintaan.

## 4. Alur utama

1. **Menyiapkan properti.** Admin menugaskan properti kepada pemilik. Pemilik mengisi profil, fasilitas, tipe kamar, tarif, nomor kamar, dan keadaan awal setiap kamar sebelum memublikasikan katalog.
2. **Memilih kamar.** Customer memilih tanggal mulai dan lama sewa. Sistem menampilkan kamar yang tersedia selama seluruh periode, harga dasar beserta satuannya, potongan, dan total tagihan.
3. **Memesan.** Setelah Customer mengonfirmasi ringkasan, sistem memeriksa kembali ketersediaan dan membuat pesanan dengan nomor unik, tenggat bayar, serta harga yang disepakati. Kamar ditahan untuk periode tersebut.
4. **Membayar.** Sebagai usulan awal, Customer mentransfer pembayaran penuh dan mengunggah bukti. Pemilik atau Admin memeriksa transaksi, kemudian menyetujui atau menolak bukti dengan alasan. Customer menerima pemberitahuan hasilnya.
5. **Menghuni kamar.** Saat kedatangan, pengelola mencatat check-in dari pesanan terkonfirmasi. Selama masa tinggal, pengelola dapat mencatat kunjungan tamu. Saat check-out, pengelola menutup masa hunian dan menentukan apakah kamar siap digunakan atau perlu perbaikan.

## 5. Kebutuhan fungsional dan kriteria penerimaan

| ID | Fitur | Kriteria penerimaan |
| --- | --- | --- |
| F01 | Autentikasi dan otorisasi | Ketiga peran dapat masuk, keluar, dan memulihkan akses akun. Pemilik A ditolak saat membuka transaksi milik properti B melalui URL langsung. Customer hanya dapat mengakses transaksi pribadinya. |
| F02 | Data kos, hotel, dan penginapan | Pengelola dapat membuat, mengubah, memublikasikan, dan mengarsipkan properti menurut jenisnya. Katalog menampilkan nama, lokasi, foto yang tersedia, fasilitas, dan kontak pengelola. Riwayat pesanan tetap dapat dibaca setelah properti diarsipkan. |
| F03 | Kamar dan tipe kamar | Satu properti memiliki banyak tipe dan unit kamar. Tipe menyimpan ukuran, fasilitas, harga, dan satuan sewa. Nomor unit unik dalam satu properti. Muham Family Kost dapat dicatat sebagai 24 unit dengan satu tipe dan tarif tahunan yang sama. Tarif properti lain dikonfigurasi tersendiri. |
| F04 | Booking online | Pencarian memakai tanggal mulai dan akhir. Dua Customer yang serentak memesan unit terakhir untuk periode yang bertabrakan menghasilkan paling banyak satu pesanan aktif. Customer lain mendapat informasi bahwa kamar sudah dipesan. |
| F05 | Pengelolaan pesanan | Pengelola dapat mencari pesanan menurut kode, properti, tanggal, dan status. Detail menampilkan periode, kamar, rincian harga, tenggat, serta riwayat perubahan status. Pesanan yang kedaluwarsa atau dibatalkan melepaskan penahanan kamar. |
| F06 | Pembayaran | Pengelola dapat memeriksa nominal dan bukti, menyetujui pembayaran, atau meminta bukti pengganti dengan alasan. Bukti yang sedang diperiksa mempertahankan penahanan kamar. Persetujuan berulang atas transaksi yang sama hanya mencatat satu penerimaan. |
| F07 | Penghuni dan tamu | Check-in menghubungkan penghuni, kamar, pesanan, dan masa tinggal. Pengelola dapat mencatat penghuni lama beserta periode hunian saat migrasi. Buku tamu mencatat nama, penghuni tujuan, waktu masuk, dan waktu keluar secara terpisah dari daftar penghuni. |
| F08 | Dashboard dan statistik | Admin dapat memfilter properti dan periode. Pemilik melihat angka propertinya. Pengguna dapat membuka daftar transaksi atau kamar yang membentuk angka ringkasan. |
| F09 | Notifikasi | Pusat notifikasi dalam aplikasi mendukung status dibaca. Customer mendapat notifikasi pesanan, tenggat, dan hasil verifikasi. Pengelola mendapat notifikasi pesanan dan bukti baru. Kedua pihak mendapat pengingat masa sewa berakhir dengan waktu yang dapat ditetapkan pengelola. |
| F10 | Diskon kamar | Pengelola dapat menetapkan diskon nominal atau persentase per tipe kamar dengan periode promosi. Ringkasan menampilkan harga awal, potongan, dan total sebelum Customer mengonfirmasi. Mengubah promosi tidak mengubah pesanan yang sudah dibuat. |
| F11 | Antarmuka modern dan responsif | Pada lebar layar 360 piksel, Customer dapat memilih tanggal, memeriksa total, memesan, serta mengunggah bukti tanpa menggulir halaman secara horizontal. Status dapat dibedakan melalui teks. Formulir memiliki label dan pesan kesalahan yang menjelaskan perbaikannya. |
| F12 | Chatbot AI | Chatbot menjawab dalam bahasa Indonesia berdasarkan katalog aktif untuk properti yang dipilih. Pertanyaan tentang tarif Muham Family Kost menghasilkan Rp6.000.000 per kamar per tahun sebelum diskon. Pertanyaan tentang ukuran menghasilkan 3 × 4 meter di luar kamar mandi. Jika informasi belum tercatat, chatbot menyatakan hal tersebut dan mengarahkan pengguna ke kontak pengelola. |

## 6. Aturan bisnis yang diusulkan

- **Periode sewa.** Muham Family Kost menawarkan sewa tahunan. Antarmuka menampilkan tanggal akhir sebelum konfirmasi. Tanggal akhir merupakan tanggal kamar dapat dipesan kembali, sepanjang status operasionalnya siap. Model tarif mendukung satuan per malam untuk hotel dan penginapan yang mengaktifkannya.
- **Ketersediaan.** Kamar harus aktif, siap digunakan untuk periode pilihan, dan bebas dari benturan dengan penahanan, pesanan terkonfirmasi, masa hunian, atau jadwal perbaikan. Pemeriksaan dan penahanan dilakukan sebagai satu transaksi.
- **Status pesanan.** Alur normal bergerak dari menunggu pembayaran ke menunggu verifikasi, terkonfirmasi, sedang dihuni, lalu selesai. Pesanan tanpa bukti menjadi kedaluwarsa setelah tenggat. Jika bukti ditolak, pengelola menetapkan tenggat pengiriman ulang yang terlihat oleh Customer. Pesanan terbayar yang dibatalkan perlu mencatat keputusan pengembalian dana dan petugas yang memprosesnya.
- **Diskon.** Usulan awal menggunakan tanggal pemesanan untuk menentukan promosi aktif. Jika ada beberapa promosi yang memenuhi syarat, gunakan satu potongan terbesar. Total minimum Rp0. Sebagai contoh uji, diskon 10% atas sewa satu tahun menghasilkan potongan Rp600.000 dan tagihan Rp5.400.000.
- **Chatbot.** Gunakan harga, fasilitas, dan promosi dari data yang sama dengan katalog. Jika pertanyaan menyebut beberapa properti atau tipe kamar, minta pengguna memilih. Jawaban tentang ketersediaan memerlukan periode dan hasil pemeriksaan inventaris terbaru. Chatbot hanya mengakses informasi publik.

## 7. Definisi laporan

| Indikator | Definisi operasional |
| --- | --- |
| Okupansi pada tanggal pilihan | Jumlah kamar dengan penghuni aktif dibagi jumlah kamar aktif yang tidak dalam perbaikan, dikali 100%. Tampilkan pembilang dan penyebut. Jika penyebut nol, tampilkan “Tidak tersedia”. |
| Pesanan dalam periode | Jumlah pesanan berdasarkan tanggal dibuat, dikelompokkan menurut status. |
| Penerimaan dalam periode | Jumlah pembayaran terverifikasi menurut tanggal persetujuan. Tampilkan pengembalian dana yang sudah diproses secara terpisah serta penerimaan bersih setelah pengembalian. |
| Sewa segera berakhir | Daftar penghuni, kamar, dan tanggal akhir kontrak dalam rentang tanggal yang dipilih. |

## 8. Data dan perlindungan

Entitas utama mencakup akun, penugasan pemilik, properti, tipe kamar, unit kamar, jadwal perbaikan, promosi, pesanan, pembayaran, pengembalian dana, masa hunian, kunjungan tamu, dan notifikasi. Pesanan menyimpan salinan tarif, satuan sewa, potongan, dan total saat dikonfirmasi oleh Customer.

Simpan kata sandi sebagai hash dan gunakan HTTPS pada layanan produksi. Batasi akses bukti bayar pada Customer terkait dan pengelola yang berwenang. Validasi jenis serta ukuran unggahan. Catat petugas, waktu, dan alasan untuk perubahan pembayaran, pembatalan, dan hak akses. Batasi data penghuni dan tamu pada informasi yang dibutuhkan untuk pengelolaan masa tinggal.

## 9. Skenario validasi sebelum peluncuran

- **Inventaris awal.** Dengan data uji 24 kamar, 12 dihuni dan 2 dalam perbaikan, katalog menawarkan 10 kamar untuk periode yang sama jika tidak ada pesanan lain. Dashboard menunjukkan okupansi 12/22 atau 54,5%.
- **Pesanan sampai selesai.** Customer memesan satu tahun saat diskon 10% aktif. Pengelola menyetujui pembayaran Rp5.400.000, mencatat check-in, satu kunjungan tamu, lalu check-out. Riwayat Customer, daftar penghuni, dan laporan penerimaan mencerminkan setiap langkah.
- **Jawaban chatbot.** Pertanyaan “Apa saja yang termasuk dalam sewa?” menyebut kelima fasilitas mitra. Untuk “Apakah listrik termasuk?”, chatbot menyampaikan bahwa informasi belum tersedia hingga pengelola memperbarui katalog.
- **Privasi dan perangkat.** Uji akses lintas akun untuk halaman detail dan berkas bukti pembayaran. Jalankan alur booking dari katalog sampai bukti terkirim pada ponsel dan desktop.

## 10. Keputusan yang perlu dikonfirmasi dengan mitra

| Topik | Keputusan sebelum peluncuran |
| --- | --- |
| Data properti | Nama kos, alamat, kontak, foto, nomor unit, status awal tiap kamar, jenis kamar mandi, dan ketentuan listrik. |
| Sewa | Aturan tanggal mulai dan akhir, tanggal mulai 29 Februari, perpanjangan, deposit, serta kemungkinan cicilan. |
| Pembayaran | Persetujuan alur transfer manual, rekening tujuan, tenggat bayar dan verifikasi, serta kebijakan pembatalan dan pengembalian dana. |
| Operasional | Aturan kunjungan tamu, data yang wajib dicatat, masa penyimpanan data, dan jadwal pengingat kontrak. |
| Properti lain | Jenis properti yang akan dipublikasikan saat peluncuran, satuan tarif, dan aturan check-in serta check-out masing-masing. |
