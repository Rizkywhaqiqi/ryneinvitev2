import { useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { SlidersHorizontal, X } from "lucide-react";
import { useApp } from "../lib/app";
import { TemplateCard } from "../components/Commerce";
import { rupiah } from "../lib/api";
export default function Catalog() {
  const { config, catalog, catalogError } = useApp();
  const [sp, setSp] = useSearchParams(),
    sheet = useRef<HTMLDialogElement>(null);
  const get = (k: string) => sp.get(k) || "";
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(sp);
    if (v) n.set(k, v);
    else n.delete(k);
    setSp(n, { replace: true });
  };
  if (!config)
    return catalogError ? null : (
      <p className="p-10 text-center">Memuat katalog…</p>
    );
  const price = (code: string) =>
    config.packages.find((p) => p.code === code)?.price ?? 0;
  const category = (code: string) =>
    config.categories.find((c) => c.code === code)?.name || code;
  const styles = Array.from(
    new Set(catalog.flatMap((c) => c.style_tags)),
  ).sort();
  const items = catalog.filter(
    (c) =>
      (!get("akses") ||
        c.collection_rank <=
          (config.packages.find((p) => p.code === get("akses"))?.rank ?? 0)) &&
      (!get("kategori") || get("kategori") === c.category_code) &&
      (!get("paket") || c.collection === get("paket")) &&
      (!get("gaya") || c.style_tags.includes(get("gaya"))) &&
      (!get("maks") || price(c.collection) <= Number(get("maks"))) &&
      [
        c.name,
        c.description,
        c.master_name,
        category(c.category_code),
        ...c.style_tags,
      ]
        .join(" ")
        .toLowerCase()
        .includes(get("q").trim().toLowerCase()),
  );
  if (get("urut"))
    items.sort((a, b) =>
      get("urut") === "nama"
        ? a.name.localeCompare(b.name, "id")
        : (price(a.collection) - price(b.collection)) *
          (get("urut") === "naik" ? 1 : -1),
    );
  const reset = () => setSp({}, { replace: true });
  const filters = (
    <div className="grid gap-5 text-sm">
      <div className="flex justify-between items-center">
        <b className="text-ember">Filter koleksi</b>
        <button className="underline text-ember" onClick={reset}>
          Reset
        </button>
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-3 eyebrow">Paket</legend>
        {[{ name: "Semua paket", code: "", price: 0 }, ...config.packages].map(
          (p) => (
            <label key={p.code} className="flex gap-2 items-center py-1">
              <input
                type="radio"
                checked={get("paket") === p.code}
                onChange={() => set("paket", p.code)}
              />
              {p.name}
              {p.code && (
                <span className="ml-auto text-stone text-xs">
                  {rupiah(p.price)}
                </span>
              )}
            </label>
          ),
        )}
      </fieldset>
      <label>
        <span className="label">Gaya desain</span>
        <select
          className="field"
          value={get("gaya")}
          onChange={(e) => set("gaya", e.target.value)}
        >
          <option value="">Semua gaya</option>
          {styles.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <label>
        <span className="label">Harga maksimal</span>
        <input
          type="number"
          className="field"
          min="0"
          value={get("maks")}
          placeholder="Tanpa batas"
          onChange={(e) => set("maks", e.target.value)}
        />
      </label>
    </div>
  );
  return (
    <div className="wrap py-8">
      <section className="glass p-6">
        <div className="flex gap-4 flex-wrap items-center justify-between">
          <div>
            <h1 className="display !text-3xl">Katalog Template Undangan</h1>
            <p className="text-stone text-sm mt-2" data-testid="catalog-count">
              {get("akses") && (
                <button className="chip" onClick={() => set("akses", "")}>
                  Akses {get("akses")} ×
                </button>
              )}{" "}
              {items.length} desain · {config.packages.length} pilihan paket
            </p>
          </div>
          <div className="flex flex-wrap sm:flex-nowrap gap-2 w-full lg:w-auto">
            <input
              className="field sm:w-60"
              type="search"
              aria-label="Cari template"
              placeholder="Cari nama atau gaya…"
              value={get("q")}
              onChange={(e) => set("q", e.target.value)}
              data-testid="catalog-search"
            />
            <select
              className="field flex-1 sm:w-auto"
              aria-label="Urutan"
              value={get("urut")}
              onChange={(e) => set("urut", e.target.value)}
            >
              <option value="">Pilihan studio</option>
              <option value="naik">Harga terendah</option>
              <option value="turun">Harga tertinggi</option>
              <option value="nama">Nama A–Z</option>
            </select>
            <button
              className="btn-ghost lg:hidden"
              onClick={() => sheet.current?.showModal()}
            >
              <SlidersHorizontal size={15} />
              Filter
            </button>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap border-t border-mist mt-5 pt-4">
          {[{ code: "", name: "Semua" }, ...config.categories].map((c) => (
            <button
              key={c.code}
              aria-pressed={get("kategori") === c.code}
              className={
                "chip " + (get("kategori") === c.code ? "chip-on" : "")
              }
              onClick={() => set("kategori", c.code)}
            >
              {c.name}
            </button>
          ))}
        </div>
      </section>
      <div className="mt-6 grid gap-5 lg:grid-cols-[240px_1fr] items-start">
        <aside className="hidden lg:block glass p-5 sticky top-24">
          {filters}
        </aside>
        <dialog className="sheet" ref={sheet} aria-label="Filter koleksi">
          <button
            className="mb-4 btn-ghost"
            onClick={() => sheet.current?.close()}
          >
            <X size={16} />
            Tutup
          </button>
          {filters}
          <button
            className="btn-primary mt-6 w-full"
            onClick={() => sheet.current?.close()}
          >
            Lihat{" "}
            {get("akses") && (
              <button className="chip" onClick={() => set("akses", "")}>
                Akses {get("akses")} ×
              </button>
            )}{" "}
            {items.length} desain
          </button>
        </dialog>
        {items.length ? (
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {items.map((c) => (
              <TemplateCard item={c} key={c.slug} />
            ))}
          </div>
        ) : (
          <div className="glass p-10 text-center">
            <p>Belum ada desain yang sesuai.</p>
            <button className="btn-ghost mt-4" onClick={reset}>
              Reset filter
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
