import { useEffect, useState } from "react";
import { Link, NavLink, Route, Routes, useNavigate, useSearchParams } from "react-router-dom";
import { api, apiUrl, CATEGORY_LABEL, dateID, PACKAGE_RANK, rupiah } from "../lib/api";
import { useApp } from "../lib/app";

const tabs = [["", "Undangan Saya"], ["buat", "Buat Undangan"], ["referral", "Referral"], ["riwayat", "Riwayat Pembelian"], ["akun", "Pengaturan Akun"], ["bantuan", "Bantuan"]];
const STATUS: Record<string, string> = { draft: "Draf", published: "Terbit", unpublished: "Disembunyikan", expired: "Kedaluwarsa", pending: "Menunggu pembayaran", active: "Aktif", paid: "Lunas", cancelled: "Dibatalkan", refunded: "Dikembalikan" };

export default function Dashboard() {
  const { user, logout } = useApp();
  const nav = useNavigate();
  return (
    <div className="mx-auto max-w-6xl px-6 pt-12">
      <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="eyebrow">Dasbor</p><h1 className="display mt-2 text-6xl">Halo, {user?.name}</h1></div><button className="btn-ghost" onClick={async () => { await logout(); nav("/"); }} data-testid="logout-btn">Keluar</button></div>
      <nav className="mt-8 flex gap-1 overflow-x-auto pb-2">{tabs.map(([to, l]) => <NavLink key={to} end to={`/dashboard${to ? "/" + to : ""}`} data-testid={`dash-tab-${to || "undangan"}`} className={({ isActive }) => `chip whitespace-nowrap ${isActive ? "chip-on" : "bg-white/50 hover:bg-white"}`}>{l}</NavLink>)}</nav>
      <div className="mt-8">
        <Routes>
          <Route index element={<MyInvitations />} />
          <Route path="buat" element={<Create />} />
          <Route path="referral" element={<Referral />} />
          <Route path="riwayat" element={<Orders />} />
          <Route path="akun" element={<Account />} />
          <Route path="bantuan" element={<div className="glass p-8"><p>Butuh bantuan? Lihat <Link className="underline" to="/faq">FAQ</Link> atau <Link className="underline" to="/kontak">hubungi dukungan</Link>.</p></div>} />
        </Routes>
      </div>
    </div>
  );
}

function MyInvitations() {
  const [items, setItems] = useState<any[] | null>(null);
  useEffect(() => { api("/api/invitations").then((r) => setItems(r.items)); }, []);
  if (!items) return <p className="text-stone">Memuat…</p>;
  if (!items.length) return <div className="glass p-10 text-center" data-testid="no-invitations"><p className="font-display text-3xl">Belum ada undangan</p><p className="mt-2 text-stone">Pilih template dan paket untuk memulai.</p><div className="mt-6 flex justify-center gap-2"><Link to="/katalog" className="btn-primary">Pilih Template</Link><Link to="/dashboard/buat" className="btn-ghost">Gunakan hak undangan</Link></div></div>;
  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
      {items.map((i) => {
        const url = `${location.origin}/u/${i.slug}`;
        return (
          <article key={i.id} className="glass flex min-w-0 gap-5 p-5" data-testid={`invitation-card-${i.id}`}>
            <img src={apiUrl(i.thumbnail_url)} alt="" className="h-40 w-28 shrink-0 rounded-2xl object-cover" />
            <div className="min-w-0 flex-1">
              <p className="eyebrow">{CATEGORY_LABEL[i.category_code]} · {i.package_code}</p>
              <h3 className="mt-1 truncate font-display text-2xl">{i.title}</h3>
              <p className="mt-1 text-sm"><span className={`rounded-full px-2 py-0.5 text-xs ${i.status === "published" ? "bg-pine text-white" : "bg-mist"}`} data-testid={`invitation-status-${i.id}`}>{STATUS[i.status]}</span>{i.entitlement_status === "pending" && <span className="ml-2 text-xs text-ember">Menunggu pembayaran</span>}</p>
              <p className="mt-1 text-xs text-stone">Aktif hingga: {i.active_until ? dateID(i.active_until) : "Dimulai saat terbit"} · {i.guest_count} tamu</p>
              <div className="mt-3 flex flex-wrap gap-1.5 text-sm">
                <Link to={`/editor/${i.id}`} className="chip bg-white/60" data-testid={`invitation-edit-${i.id}`}>Edit</Link>
                <Link to={`/editor/${i.id}`} className="chip bg-white/60">Pratinjau</Link>
                <Link to={`/tamu/${i.id}`} className="chip bg-white/60" data-testid={`invitation-guests-${i.id}`}>Kelola tamu</Link>
                {i.status === "published" && <a className="chip bg-white/60" href={`https://wa.me/?text=${encodeURIComponent(url)}`} target="_blank" rel="noopener noreferrer" data-testid={`invitation-share-${i.id}`}>Bagikan</a>}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function Create() {
  const { catalog } = useApp();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const [ents, setEnts] = useState<any[]>([]);
  const [ent, setEnt] = useState("");
  const [theme, setTheme] = useState(sp.get("template") || "");
  const [title, setTitle] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => { api("/api/me/entitlements").then((r) => { const free = r.items.filter((e: any) => !e.invitation_id); setEnts(free); if (free[0]) setEnt(free.find((e: any) => e.id === sp.get("entitlement"))?.id || free[0].id); }); }, []);
  const sel = ents.find((e) => e.id === ent);
  const allowed = catalog.filter((c) => sel && c.collection_rank <= PACKAGE_RANK[sel.package_code]);
  const create = async () => { setErr(""); try { const r = await api("/api/invitations", { body: { entitlement_id: ent, theme_slug: theme, title } }); nav(`/editor/${r.id}`); } catch (e: any) { setErr(e.message); } };
  if (!ents.length) return <div className="glass p-10" data-testid="no-entitlements"><p className="font-display text-3xl">Belum ada hak undangan yang tersedia</p><p className="mt-2 text-stone">Setiap pembelian paket memberikan satu hak undangan.</p><Link className="btn-primary mt-6" to="/harga">Pilih Paket</Link></div>;
  return (
    <div className="glass grid gap-6 p-8">
      <label><span className="label">Hak undangan</span><select className="field" value={ent} onChange={(e) => setEnt(e.target.value)} data-testid="create-entitlement">{ents.map((e) => <option key={e.id} value={e.id}>{e.package_name} · {STATUS[e.status]} · {dateID(e.created_at)}</option>)}</select></label>
      <label><span className="label">Judul undangan</span><input className="field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Contoh: Pernikahan Raka & Sekar" data-testid="create-title" /></label>
      <div><span className="label">Template (sesuai paket)</span><div className="grid grid-cols-3 gap-3 md:grid-cols-6">{allowed.map((c) => <button key={c.slug} onClick={() => setTheme(c.slug)} data-testid={`create-theme-${c.slug}`} className={`rounded-2xl p-1 text-left ${theme === c.slug ? "ring-2 ring-ember" : ""}`}><img src={apiUrl(c.thumbnail_url)} alt="" className="aspect-[3/4] w-full rounded-xl object-cover" /><p className="mt-1 text-xs">{c.name}</p></button>)}</div></div>
      {err && <p className="text-sm text-ember" data-testid="create-error">{err}</p>}
      <button className="btn-primary justify-self-start" disabled={!ent || !allowed.some((c) => c.slug === theme)} onClick={create} data-testid="create-submit">Buat & Mulai Personalisasi</button>
    </div>
  );
}

function Referral() {
  const { user } = useApp();
  const link = `${location.origin}/daftar?ref=${user?.referral_code}`;
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <div className="glass p-8"><p className="eyebrow">Kode referral Anda</p><p className="mt-3 font-display text-5xl" data-testid="referral-code">{user?.referral_code}</p><p className="mt-6 break-all text-sm text-stone" data-testid="referral-link">{link}</p><button className="btn-ghost mt-4" onClick={() => navigator.clipboard.writeText(link)} data-testid="referral-copy">Salin tautan</button></div>
      <div className="glass p-8"><p className="eyebrow">Komisi & penarikan</p><p className="mt-3 text-stone">Saldo komisi, riwayat, kampanye musiman, dan penarikan akan aktif bersamaan dengan pembayaran DOKU (Fase 3). Atribusi kode referral pada pesanan sudah dicatat.</p></div>
    </div>
  );
}

function Orders() {
  const [items, setItems] = useState<any[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const load = () => api("/api/me/orders").then((r) => { setItems(r.items); setError(""); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const pay = async (id: string) => {
    setBusy(id); setError(""); setNotice("");
    try {
      const r = await api<{ payment_url: string }>(`/api/orders/${id}/pay`, { method: "POST" });
      location.assign(r.payment_url);
    } catch(e: any) { setError(e.message); } finally { setBusy(""); }
  };
  const check = async (id: string) => {
    setBusy(id); setError(""); setNotice("");
    try {
      const r = await api<{ status: string }>(`/api/orders/${id}/status`, { method: "POST" });
      await load();
      setNotice(r.status === "success" || r.status === "paid" ? "Pembayaran berhasil diverifikasi." :
        r.status === "expired" ? "DOKU mengonfirmasi pembayaran kedaluwarsa. Anda dapat memesan ulang." :
        "Status pembayaran belum final. Paket belum diaktifkan.");
    } catch(e: any) { setError(e.message); } finally { setBusy(""); }
  };
  return (
    <div className="glass overflow-x-auto p-2">
      <div className="flex flex-wrap items-center justify-between gap-3 p-3"><span className="text-sm text-stone">Paket aktif setelah pembayaran terverifikasi.</span><button className="btn-ghost" disabled={!!busy} onClick={() => { setNotice(""); load(); }}>Muat ulang riwayat</button></div>
      {error && <p className="p-3 text-ember" role="alert">{error}</p>}
      {notice && <p className="p-3 text-stone" role="status">{notice}</p>}
      <table className="w-full min-w-[560px] text-sm" data-testid="orders-table"><thead><tr className="text-left text-stone"><th className="p-3 font-normal">Invoice</th><th className="p-3 font-normal">Paket</th><th className="p-3 font-normal">Total</th><th className="p-3 font-normal">Status</th><th className="p-3 font-normal">Tanggal</th><th className="p-3 font-normal">Tindakan</th></tr></thead>
      <tbody>{items.map((o) => {
        const pending = o.status === "pending";
        const timedOut = o.expires_at <= Date.now();
        const hasPayment = !!o.payment_status;
        const linkReady = Number(o.payment_link_ready) === 1;
        const canPay = pending && !timedOut && (!hasPayment || o.payment_status === "created" || (o.payment_status === "pending" && linkReady));
        const needsCheck = pending && hasPayment;
        const status = pending && timedOut ? (hasPayment ? "Perlu verifikasi DOKU" : "Kedaluwarsa") :
          pending && o.payment_status === "created" && !linkReady ? "Tautan belum tersedia" : STATUS[o.status] || o.status;
        return <tr key={o.id} className="border-t border-ink/10">
          <td className="p-3">{o.invoice_number}</td><td className="p-3 capitalize">{o.package_code}</td><td className="p-3">{rupiah(o.total)}</td>
          <td className="p-3">{status}</td><td className="p-3">{dateID(o.created_at)}</td>
          <td className="p-3"><div className="flex flex-wrap gap-2">
            {canPay && <button className="btn-ghost" disabled={!!busy} onClick={() => pay(o.id)}>{busy === o.id ? "Memproses…" : !hasPayment ? "Bayar" : linkReady ? "Lanjut bayar" : "Pulihkan pembayaran"}</button>}
            {needsCheck && <button className="btn-ghost" disabled={!!busy} onClick={() => check(o.id)}>Cek status DOKU</button>}
            {(o.status === "expired" || (pending && timedOut && !hasPayment)) && <Link className="underline" to="/harga">Pesan ulang</Link>}
          </div></td>
        </tr>;
      })}</tbody></table>
      {!items.length && <p className="p-6 text-stone">Belum ada pembelian.</p>}</div>
  );
}

function Account() {
  const { user, refresh } = useApp();
  const [f, setF] = useState({ name: user?.name || "", phone: "", current_password: "", new_password: "" });
  const [msg, setMsg] = useState("");
  const save = async () => { try { await api("/api/auth/profile", { method: "PUT", body: { name: f.name, phone: f.phone || null, ...(f.new_password ? { current_password: f.current_password, new_password: f.new_password } : {}) } }); setMsg("Tersimpan"); refresh(); } catch (e: any) { setMsg(e.message); } };
  return (
    <div className="glass grid max-w-lg gap-4 p-8">
      <p className="text-sm text-stone">{user?.email}</p>
      {(["name", "phone", "current_password", "new_password"] as const).map((k) => <label key={k}><span className="label">{{ name: "Nama", phone: "Telepon", current_password: "Kata sandi saat ini", new_password: "Kata sandi baru" }[k]}</span><input className="field" type={k.includes("password") ? "password" : "text"} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} data-testid={`account-${k}`} /></label>)}
      <button className="btn-primary justify-self-start" onClick={save} data-testid="account-save">Simpan</button>{msg && <p className="text-sm" data-testid="account-msg">{msg}</p>}
    </div>
  );
}
