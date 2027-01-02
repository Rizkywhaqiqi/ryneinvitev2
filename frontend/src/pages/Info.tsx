import { Link, useParams } from "react-router-dom";

export const FAQS: [string, string][] = [
  [
    "Apa yang saya dapatkan dari satu pembelian?",
    "Hak untuk membuat, mempersonalisasi, mempublikasikan, dan mengelola satu undangan yang di-hosting di RyneInvite. File master template tidak diberikan.",
  ],
  [
    "Bolehkah saya mencoba template sebelum membeli?",
    "Boleh. Seluruh katalog dapat dipratinjau secara langsung tanpa akun.",
  ],
  [
    "Apakah saya bisa mengganti template setelah membeli?",
    "Bisa, selama template baru termasuk dalam koleksi paket undangan Anda. Data acara tetap tersimpan.",
  ],
  [
    "Bagaimana tamu menerima undangan?",
    "Tambahkan tamu di dasbor untuk mendapatkan tautan personal, lalu bagikan melalui WhatsApp. Tautan dapat dibuka berulang kali.",
  ],
  [
    "Bagaimana jika undangan saya hapus?",
    "Menghapus undangan tidak mengembalikan hak pembelian. Gunakan fitur sembunyikan publikasi bila ingin menonaktifkan sementara.",
  ],
  [
    "Sudah membayar tetapi status masih menunggu?",
    "Buka Pesanan Saya dan pilih Periksa status pembayaran. Jangan melakukan pembayaran lagi sebelum status transaksi jelas. Jika masih terkendala, hubungi Bantuan dengan nomor invoice.",
  ],
  [
    "Metode pembayaran apa yang tersedia?",
    "Bayar dengan QRIS melalui DOKU dari aplikasi bank atau dompet digital yang mendukung QRIS. Setelah pembayaran, buka Pesanan Saya untuk melihat status. Paket aktif setelah pembayaran terverifikasi.",
  ],
];

const PAGES: Record<string, { title: string; body: [string, string][] }> = {
  tentang: {
    title: "Tentang RyneInvite",
    body: [
      [
        "Undangan digital, lebih personal",
        "RyneInvite membantu Anda merancang undangan digital untuk pernikahan, lamaran, dan ulang tahun.",
      ],
      [
        "Dari persiapan hingga hari acara",
        "Coba desain di katalog, pilih paket, lalu atur detail acara, bagikan tautan personal dan kelola konfirmasi kehadiran dari dasbor.",
      ],
    ],
  },
  faq: { title: "FAQ", body: FAQS },
  kontak: {
    title: "Kontak & Dukungan",
    body: [
      [
        "Bantuan pelanggan",
        "Masuk ke dasbor dan kirim pertanyaan. Untuk bantuan pembayaran, sertakan nomor tagihan. Simpan kata sandi dan kode verifikasi Anda.",
      ],
      [
        "Jawaban dari tim",
        "Lihat jawaban dan riwayat pertanyaan di menu Bantuan pada dasbor.",
      ],
    ],
  },
  syarat: {
    title: "Syarat Layanan",
    body: [
      [
        "Lisensi penggunaan",
        "Pembelian memberikan hak penggunaan hosted untuk satu undangan. Pembeli tidak memperoleh hak distribusi ulang, unduhan kode sumber, atau arsip master template.",
      ],
      [
        "Konten pelanggan",
        "Pelanggan bertanggung jawab atas foto, teks, dan musik yang diunggah serta memastikan memiliki hak untuk menggunakannya.",
      ],
      [
        "Masa aktif",
        "Undangan aktif sesuai masa aktif paket yang ditetapkan pada saat pembelian.",
      ],
      [
        "Catatan",
        "Dokumen ini adalah draf awal dan perlu ditinjau oleh penasihat hukum sebelum peluncuran.",
      ],
    ],
  },
  privasi: {
    title: "Kebijakan Privasi",
    body: [
      [
        "Data yang dikumpulkan",
        "Nama, email, data acara, daftar tamu, RSVP, dan ucapan tamu yang Anda masukkan.",
      ],
      [
        "Penggunaan",
        "Data digunakan untuk menampilkan undangan dan mengelola tamu. Daftar tamu tidak pernah ditampilkan kepada publik.",
      ],
      [
        "Keamanan",
        "Kata sandi disimpan dalam bentuk hash. Template dijalankan di lingkungan terisolasi tanpa akses ke data akun.",
      ],
      [
        "Catatan",
        "Dokumen ini adalah draf awal dan perlu ditinjau oleh penasihat hukum sebelum peluncuran.",
      ],
    ],
  },
  referral: {
    title: "Program Referral",
    body: [
      [
        "Satu program untuk semua",
        "Setiap akun terdaftar otomatis memiliki kode referral dan tautan untuk dibagikan. Tidak ada tingkatan atau jenjang.",
      ],
      [
        "Status",
        "Lihat persentase komisi di Dasbor → Referral. Untuk mitra aktif, komisi dihitung dari pembayaran bersih dengan kode referral yang valid. Saldo ditahan saat pencairan diajukan dan dikembalikan jika permintaan ditolak.",
      ],
    ],
  },
};

export default function Info({ page }: { page?: string }) {
  const params = useParams();
  const p = PAGES[page || params.page || "faq"];
  return (
    <div className="mx-auto max-w-3xl px-6 pt-16">
      <h1 className="display text-5xl sm:text-7xl" data-testid="info-title">
        {p.title}
      </h1>
      {page === "kontak" && (
        <Link className="btn-primary mt-6" to="/dashboard/bantuan">
          Buka pusat bantuan
        </Link>
      )}
      <div className="mt-8">
        {p.body.map(([h, t]) => (
          <section key={h} className="border-b border-ink/10 py-6">
            <h2 className="text-lg font-semibold">{h}</h2>
            <p className="mt-2 text-stone">{t}</p>
          </section>
        ))}
      </div>
    </div>
  );
}
