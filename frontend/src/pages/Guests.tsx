import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, apiUrl, dateID } from "../lib/api";

const ATT: Record<string, string> = { hadir: "Hadir", tidak: "Tidak hadir", ragu: "Ragu" };
export default function Guests() {
  const { id } = useParams();
  const [d, setD] = useState<any>(null);
  const [f, setF] = useState({ name: "", phone: "", group_name: "", pax: 1 });
  const [msg, setMsg] = useState("");
  const load = () => api(`/api/invitations/${id}/guests`).then(setD);
  useEffect(() => { load(); }, [id]);
  const add = async (e: React.FormEvent) => { e.preventDefault(); setMsg(""); try { await api(`/api/invitations/${id}/guests`, { body: f }); setF({ name: "", phone: "", group_name: "", pax: 1 }); load(); } catch (x: any) { setMsg(x.message); } };
  if (!d) return <p className="p-24 text-center text-stone">Memuat…</p>;
  const link = (t: string) => `${location.origin}/u/${d.slug}?to=${t}`;
  const wa = (g: any) => `https://wa.me/${(g.phone || "").replace(/\D/g, "").replace(/^0/, "62")}?text=${encodeURIComponent(`Kepada Yth. ${g.name},\n\nDengan hormat, kami mengundang Anda melalui tautan berikut:\n${link(g.token)}`)}`;
  return (
    <div className="mx-auto max-w-6xl px-6 pt-12">
      <Link to="/dashboard" className="text-sm text-stone">← Dasbor</Link>
      <h1 className="display mt-3 text-6xl">Kelola tamu</h1>
      {d.status !== "published" && <p className="mt-4 rounded-2xl bg-ember/10 p-3 text-sm text-ember" data-testid="guests-unpublished-note">Undangan belum terbit. Tautan tamu dapat dibuka setelah undangan diterbitkan.</p>}
      <form onSubmit={add} className="glass mt-8 grid gap-3 p-6 md:grid-cols-[2fr_1.4fr_1fr_.6fr_auto]">
        <input className="field" required placeholder="Nama tamu" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} data-testid="guest-name" />
        <input className="field" placeholder="No. WhatsApp" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} data-testid="guest-phone" />
        <input className="field" placeholder="Grup" value={f.group_name} onChange={(e) => setF({ ...f, group_name: e.target.value })} data-testid="guest-group" />
        <input className="field" type="number" min={1} max={10} value={f.pax} onChange={(e) => setF({ ...f, pax: +e.target.value })} data-testid="guest-pax" />
        <button className="btn-primary" data-testid="guest-add">Tambah</button>
      </form>
      {msg && <p className="mt-3 text-sm text-ember" data-testid="guest-msg">{msg}</p>}
      <div className="mt-4 flex items-center justify-between text-sm text-stone"><span data-testid="guest-count">{d.items.length} tamu{d.guest_limit != null ? ` dari ${d.guest_limit}` : ""}</span><a className="btn-ghost py-2" href={apiUrl(`/api/invitations/${id}/guests-export`)} data-testid="guest-export">Ekspor CSV</a></div>
      <div className="glass mt-4 overflow-x-auto p-2">
        <table className="w-full min-w-[720px] text-sm" data-testid="guest-table">
          <thead><tr className="text-left text-stone"><th className="p-3 font-normal">Nama</th><th className="p-3 font-normal">Grup</th><th className="p-3 font-normal">RSVP</th><th className="p-3 font-normal">Tautan</th><th className="p-3" /></tr></thead>
          <tbody>{d.items.map((g: any) => (
            <tr key={g.id} className="border-t border-ink/10" data-testid={`guest-row-${g.id}`}>
              <td className="p-3">{g.name}<span className="block text-xs text-stone">{g.pax} orang</span></td><td className="p-3">{g.group_name || "—"}</td>
              <td className="p-3">{g.attendance ? `${ATT[g.attendance]} (${g.rsvp_pax})` : "—"}</td>
              <td className="p-3"><div className="flex gap-1.5"><button className="chip bg-white/60 py-1 text-xs" onClick={() => navigator.clipboard.writeText(link(g.token))} data-testid={`guest-copy-${g.id}`}>Salin</button><a className="chip bg-white/60 py-1 text-xs" href={wa(g)} target="_blank" rel="noopener noreferrer" data-testid={`guest-wa-${g.id}`}>WhatsApp</a></div></td>
              <td className="p-3 text-right"><button className="text-xs text-ember" onClick={async () => { if (confirm(`Hapus ${g.name}?`)) { await api(`/api/invitations/${id}/guests/${g.id}`, { method: "DELETE" }); load(); } }} data-testid={`guest-delete-${g.id}`}>Hapus</button></td>
            </tr>))}</tbody>
        </table>
      </div>
      <div className="mt-10 grid gap-5 md:grid-cols-2">
        <div className="glass p-6"><h2 className="font-display text-3xl">RSVP masuk</h2><ul className="mt-4 grid gap-2 text-sm" data-testid="rsvp-list">{d.rsvp.map((r: any, i: number) => <li key={i} className="flex justify-between border-t border-ink/10 pt-2"><span>{r.name}</span><span className="text-stone">{ATT[r.attendance]} · {r.pax}</span></li>)}{!d.rsvp.length && <li className="text-stone">Belum ada.</li>}</ul></div>
        <div className="glass p-6"><h2 className="font-display text-3xl">Ucapan tamu</h2><ul className="mt-4 grid gap-3 text-sm" data-testid="wish-list">{d.wishes.map((w: any) => <li key={w.id} className="border-t border-ink/10 pt-2"><b>{w.name}</b> <span className="text-xs text-stone">{dateID(w.created_at)}</span><p className="text-stone">{w.message}</p></li>)}{!d.wishes.length && <li className="text-stone">Belum ada.</li>}</ul></div>
      </div>
    </div>
  );
}
