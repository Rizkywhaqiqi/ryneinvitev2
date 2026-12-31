import { MusicPicker, NO_MUSIC, type MusicValue } from "../components/MusicLibrary";
import { FilePick } from "../components/FilePick";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import InvitationFrame from "../components/InvitationFrame";
import { api, apiUrl } from "../lib/api";

type Slot = { id: string; scene: string; purpose: string; role: string; width: number; height: number; transparent: boolean; optional?: boolean; file: string };
const NUM: [string, string, number, number][] = [["x", "Posisi X (%)", -50, 50], ["y", "Posisi Y (%)", -50, 50], ["w", "Lebar (%)", 10, 200], ["rotation", "Rotasi (°)", -45, 45], ["opacity", "Opasitas", 0, 1], ["z", "Urutan lapisan", 0, 10]];

export default function Studio() {
  const { id } = useParams();
  const [t, setT] = useState<any>(null);
  const [ov, setOv] = useState<any>({ slots: {}, colors: {}, fonts: {}, typography: {}, hotspots: {} });
  const [sel, setSel] = useState("");
  const [device, setDevice] = useState<"mobile" | "desktop">("mobile");
  const [msg, setMsg] = useState("");
  const [music, setMusic] = useState<MusicValue>(NO_MUSIC);
  const [musicChanged, setMusicChanged] = useState(false);
  const [frameKey,setFrameKey] = useState(0);
  const load = () => api(`/api/admin/themes/${id}`).then((r) => { setT(r.theme); setMusic(r.theme.demo_json?.music || NO_MUSIC); setMusicChanged(false); setOv({ slots: {}, colors: {}, fonts: {}, typography: {}, hotspots: {}, ...r.theme.overrides_json }); setSel(r.theme.assets_json.slots?.[0]?.id || ""); });
  useEffect(() => { load(); }, [id]);
  if (!t) return <p className="p-24 text-center text-stone">Memuat Studio…</p>;
  const slots: Slot[] = t.assets_json.slots || [];
  const hotspots: any[] = t.assets_json.hotspots || [];
  const s = slots.find((x) => x.id === sel);
  const cur = ov.slots[sel] || {};
  const setSlot = (k: string, v: any) => setOv({ ...ov, slots: { ...ov.slots, [sel]: { ...cur, [k]: v } } });
  const save = async (publish?: boolean) => { setMsg(""); try { await api(`/api/admin/themes/${id}`, { method: "PUT", body: { overrides: ov, name: t.name, category_code: t.category_code, collection: t.collection, description: t.description, ...(musicChanged ? { music_src: music.src } : {}) } }); if (publish) await api(`/api/admin/themes/${id}/publish`, { method: "POST" }); setMusicChanged(false); setFrameKey(k=>k+1); setMsg(publish ? "Tersimpan & dipublikasikan" : "Tersimpan"); } catch (e: any) { setMsg(e.message); } };
  const replace = async (f?: File) => { if (!f) return; try { const r = await api(`/api/admin/themes/${id}/asset`, { raw: f, contentType: f.type }); setSlot("src", r.url); } catch (e: any) { setMsg(e.message); } };
  return (
    <div className="grid min-h-screen lg:grid-cols-[400px_1fr]">
      <aside className="h-screen overflow-y-auto border-r border-ink/10 bg-porcelain p-6">
        <Link to="/admin/template" className="text-sm text-stone">← Template</Link>
        <h1 className="display mt-3 text-4xl">{t.name}</h1><p className="text-sm text-stone">Studio aset · master v{t.version} · {t.status}</p>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <label className="col-span-2"><span className="label">Nama</span><input className="field" value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} data-testid="studio-name" /></label>
          <label><span className="label">Kategori</span><select className="field" value={t.category_code} onChange={(e) => setT({ ...t, category_code: e.target.value })} data-testid="studio-category"><option value="wedding">Pernikahan</option><option value="engagement">Lamaran</option><option value="birthday">Ulang tahun</option></select></label>
          <label><span className="label">Koleksi</span><select className="field" value={t.collection} onChange={(e) => setT({ ...t, collection: e.target.value })} data-testid="studio-collection"><option value="essential">Essential</option><option value="alive">Alive</option><option value="story">Story</option></select></label>
        </div>
        <p className="eyebrow mt-8">Musik bawaan</p><div className="mt-2"><MusicPicker value={music} onChange={v=>{setMusic(v);setMusicChanged(true);}} /><Link to="/admin/musik" className="mt-2 block text-xs underline">Tambah musik di Music Library</Link></div>
        <p className="eyebrow mt-8">Lapisan & aset</p>
        <div className="mt-2 grid gap-1.5">{slots.map((x) => <button key={x.id} onClick={() => setSel(x.id)} data-testid={`studio-slot-${x.id}`} className={`rounded-2xl px-4 py-2.5 text-left text-sm ${sel === x.id ? "bg-ink text-porcelain" : "bg-white/60"}`}>{x.purpose}<span className="block text-xs opacity-60">{x.scene} · {x.width}×{x.height}{x.transparent ? " · transparan" : ""}</span></button>)}</div>
        {s && (
          <div className="mt-4 grid gap-3 rounded-3xl bg-white/60 p-4">
            <p className="text-xs text-stone">{s.role}</p>
            <img src={apiUrl(cur.src || `/api/rt/v/${t.template_version_id}/${s.file}`)} alt="" className="h-28 w-full rounded-xl bg-mist object-contain" />
            <label className="text-sm">Ganti gambar <FilePick accept="image/webp,image/png,image/jpeg" onChange={(e) => replace(e.target.files?.[0])} data-testid="studio-replace" /></label>
            {NUM.map(([k, l, mn, mx]) => <label key={k} className="text-sm"><span className="flex justify-between"><span>{l}</span><span className="text-stone">{cur[k] ?? "bawaan"}</span></span><input type="range" min={mn} max={mx} step={k === "opacity" ? 0.05 : 1} value={cur[k] ?? (k === "opacity" ? 1 : k === "w" ? 100 : 0)} onChange={(e) => setSlot(k, Number(e.target.value))} className="w-full accent-[#b4532a]" data-testid={`studio-${k}`} /></label>)}
            <label className="text-sm"><span className="label">Fit</span><select className="field" value={cur.fit || ""} onChange={(e) => setSlot("fit", e.target.value)} data-testid="studio-fit"><option value="">Bawaan</option><option value="cover">Cover</option><option value="contain">Contain</option></select></label>
            <label className="text-sm"><span className="label">Posisi crop</span><input className="field" placeholder="50% 50%" value={cur.crop || ""} onChange={(e) => setSlot("crop", e.target.value)} data-testid="studio-crop" /></label>
            {s.optional && <label className="flex gap-2 text-sm"><input type="checkbox" checked={!!cur.hidden} onChange={(e) => setSlot("hidden", e.target.checked)} />Sembunyikan dekorasi</label>}
            <button className="text-xs text-ember" onClick={() => { const n = { ...ov.slots }; delete n[sel]; setOv({ ...ov, slots: n }); }} data-testid="studio-reset-slot">Kembalikan ke aset master</button>
          </div>
        )}
        {hotspots.length > 0 && <><p className="eyebrow mt-8">Hotspot (relatif terhadap lapisan)</p>{hotspots.map((h) => <div key={h.id} className="mt-2 grid grid-cols-4 gap-1.5 text-xs"><span className="col-span-4">{h.id} → {h.slot}</span>{["x", "y", "w", "h"].map((k) => <input key={k} className="field px-2 py-1" type="number" value={ov.hotspots?.[h.id]?.[k] ?? h[k]} onChange={(e) => setOv({ ...ov, hotspots: { ...ov.hotspots, [h.id]: { ...h, ...ov.hotspots?.[h.id], [k]: Number(e.target.value) } } })} data-testid={`studio-hotspot-${h.id}-${k}`} />)}</div>)}</>}
        <p className="eyebrow mt-8">Warna</p>
        <div className="mt-2 grid grid-cols-2 gap-2">{Object.entries(ov.colors || {}).map(([k, v]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="color" value={v as string} onChange={(e) => setOv({ ...ov, colors: { ...ov.colors, [k]: e.target.value } })} data-testid={`studio-color-${k}`} />{k}</label>)}</div>
        <p className="eyebrow mt-8">Tipografi</p>
        <div className="mt-2 grid gap-2">{Object.entries(ov.fonts || {}).map(([k, v]) => <label key={k} className="text-sm"><span className="label">{k}</span><input className="field" value={v as string} onChange={(e) => setOv({ ...ov, fonts: { ...ov.fonts, [k]: e.target.value } })} data-testid={`studio-font-${k}`} /></label>)}
          <label className="text-sm">Skala teks <input type="range" min={0.8} max={1.3} step={0.05} value={ov.typography?.scale ?? 1} onChange={(e) => setOv({ ...ov, typography: { ...ov.typography, scale: Number(e.target.value) } })} className="w-full" data-testid="studio-text-scale" /></label></div>
        <div className="sticky bottom-0 mt-8 flex gap-2 bg-porcelain py-3"><button className="btn-primary" onClick={() => save()} data-testid="studio-save">Simpan</button><button className="btn-ember" onClick={() => save(true)} data-testid="studio-publish">Simpan & Publikasikan</button></div>
        {msg && <p className="text-sm" data-testid="studio-msg">{msg}</p>}
      </aside>
      <div className="flex h-screen flex-col items-center justify-center gap-4 p-6">
        <div className="flex gap-2"><button className={`chip ${device === "mobile" ? "chip-on" : "bg-white/60"}`} onClick={() => setDevice("mobile")} data-testid="studio-mobile">Ponsel</button><button className={`chip ${device === "desktop" ? "chip-on" : "bg-white/60"}`} onClick={() => setDevice("desktop")} data-testid="studio-desktop">Desktop</button></div>
        <div className={device === "mobile" ? "phone w-[390px]" : "w-full max-w-5xl overflow-hidden rounded-3xl bg-ink p-2"}><InvitationFrame key={frameKey} src={t.preview_url} title="Pratinjau Studio" theme={ov} highlight={sel} className={`w-full bg-white ${device === "mobile" ? "h-[740px]" : "h-[620px] rounded-2xl"}`} testId="studio-preview" /></div>
      </div>
    </div>
  );
}

