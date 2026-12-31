import { useApp } from "../lib/app";
import { PackageCards } from "../components/Commerce";

const yes = "Termasuk", no = "—";
export default function Pricing() {
  const { config,configError,refreshConfig } = useApp();
  if (!config && configError) return <div className="glass mx-auto mt-12 max-w-md p-6"><p role="alert">{configError}</p><button className="btn-ghost mt-4" onClick={() => refreshConfig().catch(() => {})}>Coba lagi</button></div>;
  if (!config) return <p className="p-24 text-center text-stone">Memuat…</p>;
  const P = config.packages;
  const val = (v: number | null, unit = "") => (v == null ? "Belum ditetapkan" : `${v}${unit}`);
  const rows: [string, (p: typeof P[number]) => string][] = [
    ["Koleksi Essential", () => yes],
    ["Koleksi Alive", (p) => (p.rank >= 2 ? yes : no)],
    ["Koleksi Story", (p) => (p.rank >= 3 ? yes : no)],
    ["Tautan tamu personal, RSVP, ucapan", () => yes],
    ["QR Guest Pass & check-in", (p) => (p.qr_enabled ? "Dalam pengembangan" : no)],
    ["Batas tamu", (p) => val(p.guest_limit)],
    ["Batas foto galeri", (p) => val(p.gallery_limit)],
    ["Penyimpanan", (p) => val(p.storage_mb, " MB")],
    ["Unggah musik sendiri", (p) => (p.music_upload ? yes : no)],
    ["Masa aktif", (p) => val(p.active_days, " hari")],
  ];
  return (
    <div className="mx-auto max-w-6xl px-6 pt-16">
      <h1 className="display text-[clamp(56px,8vw,96px)]">Harga</h1>
      <p className="mt-4 max-w-lg text-stone">Harga berlaku per undangan. Paket menentukan koleksi template yang dapat digunakan.</p>
      <div className="mt-12"><PackageCards packages={P} promo={config.promotion} /></div>
      <h2 className="display mt-24 text-5xl">Perbandingan paket</h2>
      <div className="glass mt-8 overflow-x-auto p-2">
        <table className="w-full min-w-[620px] text-sm" data-testid="package-comparison">
          <thead><tr className="text-left"><th className="p-4 font-normal text-stone">Fitur</th>{P.map((p) => <th key={p.code} className="p-4 font-display text-2xl font-normal">{p.name}</th>)}</tr></thead>
          <tbody>{rows.map(([l, f]) => <tr key={l} className="border-t border-ink/10"><td className="p-4">{l}</td>{P.map((p) => <td key={p.code} className="p-4 text-stone">{f(p)}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}

