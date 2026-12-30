# Perbaikan: Preview Template "refused to connect" di Jendela Preview Emergent

Bingkai ponsel yang menampilkan template undangan masih kosong dengan pesan "refused to connect" saat RyneInvite dibuka di jendela preview Emergent. Kalau dibuka di tab browser biasa, preview tampil normal. Perbaikan ini membuat preview tampil di kedua tempat tanpa melonggarkan keamanan di produksi.

## Penyebab (sudah dipastikan dari kode)
- Setiap template berjalan di dalam bingkai terisolasi. Server mengirim aturan keamanan yang hanya mengizinkan bingkai itu tampil di dalam situs RyneInvite sendiri.
- Browser memeriksa aturan itu ke **semua lapisan di atasnya**, bukan hanya satu lapisan. Di jendela preview Emergent, RyneInvite sendiri sedang tampil di dalam halaman Emergent, dan domain Emergent tidak ada di daftar yang diizinkan. Akibatnya browser menolak menampilkan template.
- Ini tidak terjadi di tab biasa. Pengujian sebelumnya lolos karena halaman dibuka langsung, bukan di dalam jendela preview.
- Data, template, dan server tidak bermasalah. Hanya tampilannya yang diblokir oleh browser.

## Untuk siapa
- Pemilik produk (Anda), yang meninjau template dan undangan dari jendela preview Emergent.
- Di produksi, tamu undangan dan pelanggan tidak terdampak, karena di sana situsnya tidak dibuka di dalam situs lain.

## Yang diperbaiki
- Daftar situs yang boleh menampilkan bingkai template bisa diatur lewat konfigurasi, tanpa mengubah kode.
- Untuk lingkungan preview, domain jendela preview Emergent dimasukkan ke daftar itu. Pratinjau template, pratinjau di editor, dan undangan publik `/u/...` pun tampil di jendela preview.
- Untuk produksi (Cloudflare), daftar itu dibiarkan kosong. Aturan tetap seketat sekarang: hanya situs RyneInvite sendiri yang boleh menampilkan template.
- Proteksi isolasi lainnya tidak diubah. Template tetap tidak bisa membaca cookie atau sesi, mengakses jaringan, membuka pop-up, atau berpindah halaman sendiri.
- Template yang gagal dimuat tidak lagi menampilkan layar abu-abu kosong. Bingkai akan menampilkan pesan dalam bahasa Indonesia ("Pratinjau tidak dapat ditampilkan di sini" dengan tombol "Buka di tab baru"), supaya tidak membingungkan.

## Alur setelah perbaikan
1. Buka RyneInvite di jendela preview Emergent, lalu masuk ke Katalog atau detail template.
2. Bingkai ponsel langsung menampilkan template beserta animasinya.
3. Dari editor dan Studio, pratinjau langsung juga tampil di dalam jendela preview.
4. Di tab biasa dan di produksi, perilakunya tetap sama seperti sekarang.

## Kesan UI/UX
- Tidak ada perubahan tampilan selain pesan cadangan di bingkai ponsel. Pesan itu bergaya kaca dan editorial yang sama, singkat, dan dalam bahasa Indonesia.

## Tahapan
- **Tahap 1 (dikerjakan sekarang):** daftar situs pembingkai yang bisa diatur, mengaktifkan domain preview Emergent hanya di lingkungan preview, dan pesan cadangan di bingkai ponsel. Lalu diuji ulang langsung di dalam jendela preview: detail template, beranda, editor, Studio, dan undangan publik. Diuji juga di tab biasa, untuk memastikan aturan keamanan produksi tetap utuh dan template tidak bisa ditampilkan oleh situs asing.
- **Tahap 2:** lanjut ke rencana sebelumnya, yaitu DOKU Checkout (setelah kredensial sandbox tersedia), kupon, dan komisi referral.
- **Tahap 3:** QR Guest Pass dan check-in, upgrade paket, serta Profit Guard.

## Asumsi
- Domain jendela preview Emergent hanya diizinkan di lingkungan preview, tidak pernah di produksi.
- Produksi tetap memakai aturan paling ketat. Kalau suatu saat undangan perlu disematkan di situs lain (misalnya situs vendor wedding organizer), domainnya cukup ditambahkan lewat konfigurasi yang sama.
- Tidak ada perubahan pada template, harga, data pelanggan, atau alur lain.
