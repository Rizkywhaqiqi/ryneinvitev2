import { Link } from "react-router-dom";
import { useApp } from "../lib/app";
import { PackageCards } from "../components/Commerce";
import { rupiah, type Pkg } from "../lib/api";
import { Users, Send, Ticket, ScanLine, ClipboardCheck } from "lucide-react";
const yes = "Termasuk",
  no = "—";
type Row = [string, (p: Pkg) => string];
const val = (v: number | null, unit = "") =>
  v == null ? "Belum ditetapkan" : v.toLocaleString("id-ID") + unit;
const groups: [string, Row[]][] = [
  [
    "Desain & personalisasi",
    [
      ["Koleksi Essential", () => yes],
      ["Koleksi Alive", (p) => (p.rank >= 2 ? yes : no)],
      ["Koleksi Story", (p) => (p.rank >= 3 ? yes : no)],
      ["Personalisasi undangan", () => yes],
      ["Unggah musik sendiri", (p) => (p.music_upload ? yes : no)],
    ],
  ],
  [
    "Pengelolaan tamu",
    [
      ["Tautan tamu personal", () => yes],
      ["RSVP, ucapan dan doa", () => yes],
      ["Tiket QR personal", (p) => (p.qr_enabled ? yes : no)],
      ["Pemindai QR & akses petugas", (p) => (p.qr_enabled ? yes : no)],
      ["Pemantauan kehadiran", (p) => (p.qr_enabled ? yes : no)],
      ["Kapasitas daftar tamu", (p) => val(p.guest_limit ?? 1000, " tamu")],
    ],
  ],
  [
    "Layanan",
    [
      ["Penyimpanan media", (p) => val(p.storage_mb ?? 96, " MB")],
      ["Masa aktif sejak terbit", (p) => val(p.active_days ?? 180, " hari")],
      ["Pembayaran sekali", () => yes],
      ["Harga saat ini", (p) => rupiah(p.price)],
    ],
  ],
];
const flow = [
  [Users, "Daftarkan tamu"],
  [Send, "Bagikan tautan personal"],
  [Ticket, "Tamu menerima tiket QR"],
  [ScanLine, "Petugas memindai tiket"],
  [ClipboardCheck, "Kehadiran tercatat"],
] as const;
export default function Pricing() {
  const { config, catalogError, refreshConfig } = useApp();
  const P = config?.packages || [];
  return (
    <div className="mx-auto max-w-6xl px-5 sm:px-6 pt-12 sm:pt-16">
      <h1 className="display text-center">
        Setiap momen punya cara untuk dirayakan.
      </h1>
      <p className="mt-4 mx-auto text-center max-w-2xl text-stone">
        Temukan undangan digital yang sesuai dengan karakter dan cerita
        istimewamu. Personalisasi desain, bagikan kepada tamu, dan kelola
        acaramu dalam satu platform.
      </p>
      <p className="mt-4 text-center text-sm font-semibold text-ember">
        Satu kali pembayaran untuk satu undangan
      </p>
      {config ? (
        <>
          <div className="mt-10">
            <PackageCards packages={P} promo={config.promotion} />
          </div>
          <h2 className="display mt-16 sm:mt-24 text-4xl sm:text-5xl">
            Perbandingan paket
          </h2>
          <div className="glass mt-6 overflow-x-auto p-2">
            <table
              className="w-full min-w-[600px] text-sm"
              data-testid="package-comparison"
            >
              <thead>
                <tr className="text-left">
                  <th className="sticky left-0 bg-white p-4 font-normal text-stone">
                    Fitur
                  </th>
                  {P.map((p) => (
                    <th
                      key={p.code}
                      className="p-4 font-display text-xl font-normal"
                    >
                      {p.name}
                    </th>
                  ))}
                </tr>
              </thead>
              {groups.map(([group, rows]) => (
                <tbody key={group}>
                  <tr>
                    <th
                      colSpan={P.length + 1}
                      scope="colgroup"
                      className="text-left bg-mist/40 px-4 py-3 font-semibold text-ember"
                    >
                      {group}
                    </th>
                  </tr>
                  {rows.map(([label, format]) => (
                    <tr key={label} className="border-t border-ink/10">
                      <th
                        scope="row"
                        className="sticky left-0 bg-white p-4 text-left font-medium max-w-[160px]"
                      >
                        {label}
                      </th>
                      {P.map((p) => (
                        <td key={p.code} className="p-4 text-stone">
                          {format(p)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
          <p className="mt-3 text-xs text-stone">
            Tiket QR mengikuti daftar tamu yang terdaftar dan kuota paket.
            Desain dan bagian undangan tersedia sesuai template yang dipilih.
          </p>
          <section className="glass mt-12 p-6 sm:p-10">
            <h2 className="display text-4xl">Sambut tamu tanpa repot.</h2>
            <p className="mt-3 text-stone max-w-xl">
              Kelola kedatangan tamu dengan tiket QR digital. Tersedia dalam
              paket{" "}
              {P.filter((p) => p.qr_enabled)
                .map((p) => p.name)
                .join(" dan ")}
              .
            </p>
            <ol className="mt-8 grid gap-4 grid-cols-1 sm:grid-cols-5">
              {flow.map(([Icon, label], i) => (
                <li
                  key={label}
                  className="flex sm:flex-col items-center sm:items-start gap-3"
                >
                  <span className="grid place-items-center w-11 h-11 shrink-0 rounded-xl bg-mist text-ember">
                    <Icon size={22} />
                  </span>
                  <span className="text-sm font-medium">
                    {i + 1}. {label}
                  </span>
                </li>
              ))}
            </ol>
            <Link to="/katalog" className="btn-primary mt-8">
              Jelajahi koleksi
            </Link>
          </section>
        </>
      ) : (
        <div className="glass mt-10 p-8 text-center" role="status">
          {catalogError ? (
            <>
              <p>Paket belum dapat dimuat.</p>
              <button
                className="btn-ghost mt-4"
                onClick={() => refreshConfig().catch(() => {})}
              >
                Coba lagi
              </button>
            </>
          ) : (
            "Memuat pilihan paket…"
          )}
        </div>
      )}
    </div>
  );
}
