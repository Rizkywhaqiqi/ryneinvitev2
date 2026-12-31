import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { useApp } from "../lib/app";
import { TemplateCard } from "../components/Commerce";
import { CATEGORY_LABEL, PACKAGE_RANK } from "../lib/api";

export default function Catalog() {
  const { catalog,configError,configLoading,refreshConfig } = useApp();
  const [sp, setSp] = useSearchParams();
  const cat = sp.get("kategori") || "", pkg = sp.get("paket") || "", style = sp.get("gaya") || "", q = sp.get("q") || "";
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); v ? n.set(k, v) : n.delete(k); setSp(n, { replace: true }); };
  const styles = useMemo(() => Array.from(new Set(catalog.flatMap((c) => c.style_tags))).sort(), [catalog]);
  const items = catalog.filter((c) => (!cat || c.category_code === cat) && (!pkg || c.collection_rank <= PACKAGE_RANK[pkg]) && (!style || c.style_tags.includes(style)) && (!q || (c.name + c.description + c.master_name).toLowerCase().includes(q.toLowerCase())));
  const Row = ({ label, k, opts, val }: { label: string; k: string; opts: [string, string][]; val: string }) => (
    <div className="flex flex-wrap items-center gap-2"><span className="eyebrow w-20">{label}</span>
      {[["", "Semua"], ...opts].map(([v, l]) => <button key={v} onClick={() => set(k, v)} data-testid={`filter-${k}-${v || "all"}`} className={`chip text-xs ${val === v ? "chip-on" : "bg-white/50 hover:bg-white"}`}>{l}</button>)}
    </div>
  );
  return (
    <div className="mx-auto max-w-6xl px-6 pt-16">
      <h1 className="display text-[clamp(56px,8vw,96px)]">Katalog</h1>
      <div className="glass mt-10 grid gap-4 p-6">
        <input className="field" placeholder="Cari template…" value={q} onChange={(e) => set("q", e.target.value)} data-testid="catalog-search" />
        <Row label="Kategori" k="kategori" val={cat} opts={Object.entries(CATEGORY_LABEL) as [string, string][]} />
        <Row label="Paket" k="paket" val={pkg} opts={[["essential", "Essential"], ["alive", "Alive"], ["story", "Story"]]} />
        <Row label="Gaya" k="gaya" val={style} opts={styles.map((s) => [s, s] as [string, string])} />
      </div>
      {configError ? <div className="glass mt-6 p-5"><p role="alert">{configError}</p><button className="btn-ghost mt-3" onClick={() => refreshConfig().catch(() => {})}>Coba lagi</button></div> : configLoading ? <p role="status" className="mt-8 text-sm text-stone">Memuat katalog…</p> : <p className="mt-8 text-sm text-stone" data-testid="catalog-count">{items.length} template</p>}
      <div className="mt-6 grid grid-cols-2 gap-x-5 gap-y-12 md:grid-cols-3">{items.map((c, i) => <TemplateCard key={c.slug} item={c} i={i % 6} />)}</div>
      {!configLoading && !configError && items.length === 0 && <p className="py-20 text-center text-stone" data-testid="catalog-empty">Tidak ada template yang cocok dengan filter.</p>}
    </div>
  );
}

