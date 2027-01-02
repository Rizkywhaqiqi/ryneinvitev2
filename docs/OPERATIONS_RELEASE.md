# Operasional undangan dan penjualan

## Urutan rilis
1. Jalankan pemeriksaan CI dan `python tests/operations_regression.py` dari root. Gunakan basis data pengujian kosong. Skrip regresi hanya membuat SQLite dalam memori.
2. Catat versi Worker, versi aset, dan titik pemulihan D1 sebelum rilis. Terapkan migrasi 0013_operations dan 0014_commerce ke staging sebelum Worker. Pastikan aplikasi utama dan host render menggunakan versi runtime yang sama, termasuk SDK v7.
3. Gunakan dua akun pelanggan uji serta admin. Uji draf, terbit, validasi formulir RSVP, tiket pribadi, akses petugas, koreksi dan pencabutan. Periksa alamat hadiah dan media di setiap tema. Gunakan data fiktif karena demo tema terlihat publik.
4. Pastikan minimal satu tema aktif pada tingkat yang dibutuhkan sebelum menjual paket. Periksa katalog, kategori aktif, status versi dan koleksi. Bila jumlah nol, checkout baru ditolak. Perubahan koleksi tidak dilakukan oleh migrasi.
5. Di staging gunakan sandbox DOKU. Periksa tagihan termasuk diskon, pengulangan callback, perpanjangan, pembelian kuota QR dan rekonsiliasi. Pastikan pengiriman email produksi tidak aktif saat simulasi. Jangan mengirim uang untuk pengujian.
6. Setelah validasi dan persetujuan rilis, terapkan migrasi dan deploy dengan urutan sama di production. Pengaturan paket lama tetap berlaku. Tidak ada komisi, harga layanan atau kupon baru yang ditetapkan otomatis.

## Menu
- Dasbor → Petugas menampilkan acara yang ditugaskan oleh pemilik melalui Kelola tamu. Petugas memerlukan akun sendiri. Mereka dapat memindai tiket, tanpa hak mengakses daftar lengkap atau membatalkan check-in. Verifikasi email petugas sebelum memberi akses.
- Kelola tamu menerima CSV atau XLSX sederhana dengan kolom Nama, Telepon, Grup, Jumlah. Simpan nomor sebagai teks. Maksimal 200 baris per berkas. Impor bersifat atomik, berkas dengan isi identik ditolak pada undangan yang sama. Koreksi memakai ID check-in untuk mencegah penghapusan pemindaian baru.
- Studio → Data demo mengganti daftar contoh per tema saat disimpan. Gunakan data fiktif. Aset demo hasil unggahan dapat diakses publik.
- Admin → Penjualan & mitra mengelola kupon persentase sekali per akun, komisi per mitra, harga dan kuantitas layanan tambahan, pemeriksaan pencairan dan percobaan ulang penghapusan media tertunda. Kupon baru menggantikan diskon peluncuran dan tidak digabungkan dengan referral. Tarif komisi tersimpan ketika pesanan dibuat.
- Penambahan QR hanya berlaku untuk paket yang mendukung QR dengan kapasitas tamu tersisa. Bila kuota belum ditetapkan, batas internal adalah 1.000 baris tamu dan 10.000 tiket. Jangan menawarkan kuota di atas kapasitas. Hak pembelian lama mengikuti data paket saat dibeli.
- Perpanjangan hanya tersedia untuk undangan kedaluwarsa. Pelanggan perlu menerbitkan kembali setelah lunas. Jangan memberikan perpanjangan bantuan saat pesanan perpanjangan masih menunggu.
- Pencairan manual memakai saldo yang ditahan. Periksa identitas, rekening dan riwayat bank, pastikan satu petugas memproses tiap permintaan. Catat referensi unik hanya sesudah transfer berhasil. Penolakan mengembalikan saldo. Refund setelah komisi dicairkan dapat menghasilkan saldo negatif yang memerlukan rekonsiliasi. Tidak ada koneksi transfer bank otomatis.

## Jika ada kendala
Hentikan checkout baru, nonaktifkan penawaran tambahan, simpan bukti transaksi dan selesaikan rekonsiliasi pesanan tertunda sebelum mengganti versi. Jangan menghapus tabel, riwayat komisi atau data pembayaran. Versi lama tidak memahami pesanan tambahan sehingga rollback aplikasi hanya aman setelah akses pembuatan undangan dari pesanan tambahan tertunda telah ditangani. Uji ulang dengan akun terpisah setelah pemulihan.
