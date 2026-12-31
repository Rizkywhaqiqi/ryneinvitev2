import { useEffect, useState } from "react";
import { api, apiUrl } from "../lib/api";

export type MusicTrack = { id: string; title: string; genre: string; src: string; bytes: number };
export type MusicValue = { src: string; title: string };
export const NO_MUSIC: MusicValue = { src: "", title: "" };

export function MusicPicker({ value, onChange, privatePreview, disabled = false }: {
  value: MusicValue; onChange: (v: MusicValue) => void; privatePreview?: string; disabled?: boolean;
}) {
  const [items, setItems] = useState<MusicTrack[]>([]);
  const [search, setSearch] = useState("");
  const [listening, setListening] = useState("");
  const [message, setMessage] = useState("Memuat koleksi musik…");
  const load = () => api<{items: MusicTrack[]}>("/api/public/music").then(r => { setItems(r.items); setMessage(""); }).catch(e => setMessage(e.message));
  useEffect(() => { load(); }, []);
  const visible = items.filter(t => (t.title+" "+t.genre).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const selected = items.find(t => t.src === value.src);
  const sample = listening || (value.src?.startsWith("/api/pub/media/") ? privatePreview || "" : selected?.src || "");
  return <div className="grid gap-3 rounded-2xl bg-white/60 p-3">
    <div><p className="text-sm font-medium">Musik undangan</p><p className="text-xs text-stone">{selected?.title || (value.src ? value.title || "Musik pilihan" : "Tanpa musik")}</p></div>
    <label><span className="label">Cari musik</span><input className="field" placeholder="Judul atau genre" value={search} onChange={e=>setSearch(e.target.value)} data-testid="music-search" /></label>
    {message && <p role="status" className="text-xs text-stone">{message} <button type="button" className="underline" onClick={load}>Muat ulang</button></p>}
    {!message && !visible.length && <p className="text-xs text-stone">Tidak ada musik yang cocok.</p>}
    <div className="max-h-64 overflow-y-auto grid gap-2">
      {visible.map(t=><div key={t.id} className="rounded-xl border border-ink/10 p-2">
        <p className="text-sm font-medium">{t.title}</p><p className="text-xs text-stone">{t.genre}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="chip text-xs" onClick={()=>setListening(t.src)} aria-pressed={listening===t.src}>Dengarkan</button>
          <button type="button" className={`chip text-xs ${value.src===t.src?"chip-on":""}`} disabled={disabled || value.src===t.src} onClick={()=>{onChange({src:t.src,title:t.title});setListening("");}} data-testid={`music-select-${t.id}`}>{value.src===t.src?"Dipilih":"Pilih"}</button>
        </div>
      </div>)}
    </div>
    {sample && <audio key={sample} controls preload="none" src={apiUrl(sample)} className="w-full max-w-full" aria-label="Dengarkan musik" />}
    {value.src && <button type="button" className="text-left text-xs text-ember underline" disabled={disabled} onClick={()=>{setListening("");onChange(NO_MUSIC);}} data-testid="music-clear">Gunakan tanpa musik</button>}
  </div>;
}

export function AdminMusicLibrary() {
  const [items, setItems] = useState<MusicTrack[]>([]);
  const [title,setTitle] = useState("");
  const [genre,setGenre] = useState("");
  const [file,setFile] = useState<File>();
  const [search,setSearch] = useState("");
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [inputKey,setInputKey] = useState(0);
  const [licensed,setLicensed] = useState(false);
  const load = () => api<{items: MusicTrack[]}>("/api/public/music").then(r=>setItems(r.items)).catch(e=>setMessage(e.message));
  useEffect(()=>{load();},[]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || busy || !licensed) return;
    if (file.size>8*1024*1024) {setMessage("Ukuran MP3 maksimal 8 MB");return;}
    setBusy(true); setMessage("");
    try {
      await api("/api/admin/music?"+new URLSearchParams({title:title.trim(),genre:genre.trim(),licensed:"1"}),{raw:file,contentType:"audio/mpeg"});
      setTitle("");setGenre("");setFile(undefined);setLicensed(false);setInputKey(k=>k+1);
      await load();setMessage("Musik ditambahkan ke koleksi.");
    } catch(e:any) {setMessage(e.message);} finally {setBusy(false);}
  };
  return <div className="grid gap-5 lg:grid-cols-[1fr_1.3fr]">
    <form onSubmit={submit} className="glass grid content-start gap-4 p-5">
      <h2 className="font-display text-3xl">Tambah musik</h2>
      <p className="text-sm text-stone">Lagu yang ditambahkan dapat dipilih semua pelanggan dan digunakan sebagai musik bawaan template.</p>
      <label><span className="label">Judul</span><input className="field" required maxLength={120} value={title} onChange={e=>setTitle(e.target.value)} disabled={busy} /></label>
      <label><span className="label">Genre</span><input className="field" required maxLength={80} value={genre} onChange={e=>setGenre(e.target.value)} disabled={busy} placeholder="Contoh: Romantic piano" /></label>
      <label><span className="label">MP3 (maks. 8 MB)</span><input key={inputKey} className="field" type="file" required accept=".mp3,audio/mpeg" onChange={e=>setFile(e.target.files?.[0])} disabled={busy} /></label>
      <label className="flex gap-2 text-sm"><input type="checkbox" required checked={licensed} onChange={e=>setLicensed(e.target.checked)} disabled={busy} /> Saya memiliki izin penggunaan musik untuk undangan komersial.</label>
      <button className="btn-primary" type="submit" disabled={!file||!licensed||busy}>{busy?"Mengunggah…":"Tambahkan ke koleksi"}</button>
      {message&&<p role="status" className="text-sm">{message}</p>}
    </form>
    <section className="glass p-5">
      <h2 className="font-display text-3xl">Music Library</h2>
      <label className="mt-3 block"><span className="label">Cari lagu</span><input className="field" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Judul atau genre" /></label>
      <div className="mt-4 grid gap-3">{items.filter(t=>(t.title+" "+t.genre).toLowerCase().includes(search.toLowerCase())).map(t=><article key={t.id} className="rounded-2xl bg-white/60 p-3"><b>{t.title}</b><p className="text-xs text-stone">{t.genre} · {Math.round(t.bytes/1024)} KB</p><audio controls preload="none" className="mt-2 w-full" src={apiUrl(t.src)} /></article>)}</div>
    </section>
  </div>;
}
