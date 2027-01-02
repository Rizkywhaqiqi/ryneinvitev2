import { Link, useParams } from "react-router-dom";
import {
  ArrowUpRight,
  CreditCard,
  FileText,
  HelpCircle,
  Hourglass,
  ShieldCheck,
} from "lucide-react";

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
        "Ruang lingkup layanan",
        "RyneInvite menyediakan undangan digital yang dapat dipersonalisasi, dipublikasikan, dan dibagikan kepada tamu. Setiap pembelian berlaku untuk satu undangan dengan fitur dan koleksi desain sesuai paket yang dipilih.",
      ],
      [
        "Hak penggunaan desain",
        "Pembelian memberikan hak penggunaan desain melalui platform RyneInvite. Desain dapat dipersonalisasi untuk undangan Anda. Pembelian tidak mencakup pengalihan hak cipta, distribusi ulang desain, file master template, maupun kode sumber.",
      ],
      [
        "Pemesanan dan pembayaran",
        "Harga, paket, diskon yang berlaku, serta total transaksi ditampilkan sebelum pembayaran. Pembayaran diproses melalui DOKU menggunakan QRIS. Hak publikasi dan fitur berbayar tersedia setelah pembayaran terverifikasi. Status transaksi dan rincian tagihan dapat dilihat melalui Riwayat Pembelian.",
      ],
      [
        "Masa aktif dan publikasi",
        "Masa aktif mengikuti paket yang tercatat pada saat pembelian dan dihitung sejak undangan pertama kali diterbitkan. Undangan dapat diedit atau disembunyikan selama layanan masih aktif. Menyembunyikan undangan tidak menghentikan masa aktif. Setelah masa aktif berakhir, tautan publik tidak lagi dapat diakses.",
      ],
      [
        "Konten dan data tamu",
        "Pastikan foto, teks, musik, dan materi lain yang Anda unggah digunakan dengan izin yang sesuai. Jaga kerahasiaan tautan personal tamu dan data yang dikelola melalui dasbor. Informasi mengenai pengelolaan data dapat dibaca pada Kebijakan Privasi.",
      ],
      [
        "Pengelolaan undangan dan akun",
        "Gunakan dasbor untuk memperbarui informasi acara, mengelola konfirmasi kehadiran, dan membagikan tautan undangan. Fitur check-in QR tersedia sesuai paket yang mendukungnya. Jika ingin menonaktifkan undangan sementara, gunakan opsi sembunyikan publikasi. Penghapusan permanen undangan tidak mengembalikan hak pembelian.",
      ],
      [
        "Bantuan transaksi dan layanan",
        "Jika pembayaran belum terverifikasi, periksa status melalui Riwayat Pembelian sebelum melakukan pembayaran kembali. Untuk pembayaran ganda, transaksi bermasalah, atau layanan yang tidak sesuai pesanan, hubungi pusat bantuan RyneInvite dan sertakan nomor invoice agar tim dapat meninjau kendala Anda.",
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
        "Lihat persentase komisi pada menu Referral di dasbor. Untuk mitra aktif, komisi dihitung dari pembayaran bersih dengan kode referral yang valid. Saldo ditahan saat pencairan diajukan dan dikembalikan jika permintaan ditolak.",
      ],
    ],
  },
};

const legalFacts = [
  {
    icon: FileText,
    title: "Satu undangan",
    text: "Satu pembelian untuk satu undangan digital.",
  },
  {
    icon: CreditCard,
    title: "Pembayaran sekali",
    text: "Total pembayaran ditampilkan sebelum transaksi.",
  },
  {
    icon: Hourglass,
    title: "Masa aktif paket",
    text: "Dihitung sejak undangan pertama kali diterbitkan.",
  },
];

function LegalPage({
  kind,
  data,
}: {
  kind: "syarat" | "privasi";
  data: { title: string; body: [string, string][] };
}) {
  const isTerms = kind === "syarat";
  const sections = data.body.filter(([title]) => title !== "Catatan");
  const idFor = (i: number) => `${kind}-${i + 1}`;
  const toc = (
    <ol className="grid gap-1">
      {sections.map(([title], i) => (
        <li key={title}>
          <a
            href={"#" + idFor(i)}
            className="block rounded-lg px-3 py-2 text-sm leading-relaxed text-stone hover:bg-mist/40 hover:text-ember"
          >
            {title}
          </a>
        </li>
      ))}
    </ol>
  );
  return (
    <div className="mx-auto max-w-6xl px-5 sm:px-8 pt-9 sm:pt-14 pb-8">
      <nav
        aria-label="Lokasi halaman"
        className="flex items-center gap-2 text-xs sm:text-sm text-stone"
      >
        <Link to="/" className="hover:text-ember">
          Beranda
        </Link>
        <span aria-hidden="true">/</span>
        <span className="font-medium text-ember">{data.title}</span>
      </nav>
      <header className="mt-5 sm:mt-7 rounded-3xl border border-mist bg-white p-6 sm:p-10">
        <div className="flex items-start gap-4">
          <div className="shrink-0 grid place-items-center h-11 w-11 sm:h-14 sm:w-14 rounded-2xl bg-mist/60 text-ember">
            {isTerms ? (
              <FileText size={25} aria-hidden="true" />
            ) : (
              <ShieldCheck size={25} aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <h1
              className="font-display text-3xl sm:text-5xl text-ember font-semibold leading-tight tracking-tight"
              data-testid="info-title"
            >
              {data.title}
            </h1>
            <p className="mt-3 text-sm sm:text-base leading-relaxed text-stone max-w-xl">
              {isTerms
                ? "Kenali cara penggunaan RyneInvite, mulai dari memilih desain hingga publikasi dan pengelolaan undangan digital Anda."
                : "Kenali jenis data yang digunakan untuk menjalankan undangan dan fitur pengelolaan tamu di RyneInvite."}
            </p>
          </div>
        </div>
        {isTerms && (
          <div className="mt-5 grid grid-cols-3 gap-1.5 sm:mt-6 sm:gap-3">
            {legalFacts.map(({ icon: Icon, title, text }) => (
              <div
                key={title}
                className="flex flex-col items-center gap-2 rounded-xl bg-porcelain px-2 py-3 text-center sm:flex-row sm:items-start sm:gap-3 sm:p-4 sm:text-left"
              >
                <Icon
                  className="mt-0.5 text-ember shrink-0"
                  size={19}
                  aria-hidden="true"
                />
                <div>
                  <h2 className="text-[11px] sm:text-sm font-semibold leading-snug">
                    {title}
                  </h2>
                  <p className="hidden sm:block mt-1 text-xs leading-relaxed text-stone">
                    {text}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </header>
      <div className="mt-6 grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start">
        <aside className="hidden lg:block lg:sticky lg:top-24 rounded-2xl border border-mist bg-white p-4">
          <h2 className="px-3 pt-2 pb-3 font-semibold text-sm text-ember">
            Daftar isi
          </h2>
          {toc}
          <div className="mt-4 border-t border-ink/10 pt-3 px-3">
            <Link
              className="text-sm text-ember inline-flex gap-2 items-center"
              to={isTerms ? "/privasi" : "/syarat"}
            >
              {isTerms ? "Kebijakan Privasi" : "Syarat Layanan"}
              <ArrowUpRight size={14} />
            </Link>
          </div>
        </aside>
        <details className="lg:hidden rounded-2xl border border-mist bg-white p-4">
          <summary className="text-sm font-semibold text-ember">
            Daftar isi
          </summary>
          <div className="mt-3">{toc}</div>
        </details>
        <article className="rounded-2xl border border-mist bg-white px-5 sm:px-9">
          {sections.map(([title, content], i) => (
            <section
              key={title}
              id={idFor(i)}
              className="scroll-mt-28 py-6 sm:py-8 border-b last:border-b-0 border-ink/10"
            >
              <h2 className="text-lg sm:text-xl font-semibold leading-snug text-ink">
                {title}
              </h2>
              <p className="mt-3 text-[15px] sm:text-base leading-[1.8] text-stone">
                {content}
              </p>
              {isTerms && title === "Konten dan data tamu" && (
                <Link
                  className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-ember hover:underline"
                  to="/privasi"
                >
                  Baca Kebijakan Privasi
                  <ArrowUpRight size={14} />
                </Link>
              )}
            </section>
          ))}
        </article>
      </div>
      <section className="mt-6 rounded-2xl border border-mist bg-porcelain p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-5">
        <div className="flex items-start gap-3">
          <HelpCircle
            size={24}
            className="text-ember shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <div>
            <h2 className="font-semibold text-base">Butuh bantuan?</h2>
            <p className="mt-1 text-sm text-stone leading-relaxed">
              Hubungi tim RyneInvite melalui pusat bantuan untuk pertanyaan
              mengenai layanan dan transaksi.
            </p>
          </div>
        </div>
        <Link className="btn-primary shrink-0" to="/kontak">
          Pusat bantuan <ArrowUpRight size={16} />
        </Link>
      </section>
      <p className="mt-5 text-xs text-stone leading-relaxed">
        Informasi ketentuan ini masih dalam proses peninjauan. Hubungi
        RyneInvite apabila Anda membutuhkan klarifikasi.
      </p>
    </div>
  );
}

export default function Info({ page }: { page?: string }) {
  const params = useParams();
  const key = page || params.page || "faq";
  const p = PAGES[key] || PAGES.faq;
  if (key === "syarat" || key === "privasi")
    return <LegalPage kind={key} data={p} />;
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
