import { Link } from "react-router-dom";
import { CATEGORY_LABEL, rupiah, type CatalogItem, type Pkg, type Promo } from "../lib/api";
import { apiUrl } from "../lib/api";

export function PromoBar({ promo }: { promo?: Promo }) {
  if (!promo) return null;
  return promo.active ? (
    <p className="text-sm text-stone" data-testid="promo-remaining">Harga peluncuran berlaku untuk {promo.quota} undangan pertama yang terbayar. <span className="font-semibold text-ink">Tersisa {promo.remaining} dari {promo.quota}.</span></p>
  ) : <p className="text-sm text-stone" data-testid="promo-ended">Kuota harga peluncuran telah habis. Harga normal berlaku.</p>;
}

export function PackageCards({ packages, promo }: { packages: Pkg[]; promo?: Promo }) {
  return (
    <div className="grid gap-5 md:grid-cols-3">
      {packages.map((p, i) => (
        <article key={p.code} data-testid={`package-card-${p.code}`} className={`reveal relative flex flex-col p-8 ${p.code === "alive" ? "glass-dark" : "glass"}`} style={{ ["--d" as string]: i }}>
          <p className={`eyebrow ${p.code === "alive" ? "text-porcelain/60" : ""}`}>{p.description}</p>
          <h3 className="display mt-3 text-5xl">{p.name}</h3>
          <div className="mt-8">
            {p.discount > 0 && <p className="text-sm"><s className="opacity-60" data-testid={`package-normal-${p.code}`}>{rupiah(p.normal_price)}</s> <span className="ml-2 rounded-full bg-ember px-2.5 py-1 text-xs text-white" data-testid={`package-discount-${p.code}`}>Hemat {rupiah(p.discount)}</span></p>}
            <p className="mt-2 font-display text-[54px] leading-none" data-testid={`package-price-${p.code}`}>{rupiah(p.price)}</p>
            <p className={`mt-1 text-xs ${p.code === "alive" ? "text-porcelain/60" : "text-stone"}`}>per undangan</p>
          </div>
          <ul className="mt-8 grid flex-1 content-start gap-2.5 text-sm">{p.features_json.map((f) => <li key={f} className="border-t border-current/10 pt-2.5 opacity-90">{/QR Guest Pass/i.test(f) ? "QR Guest Pass (dalam pengembangan)" : f}</li>)}</ul>
          <Link to={`/katalog?paket=${p.code}`} className={`mt-8 ${p.code === "alive" ? "btn-ember" : "btn-primary"}`} data-testid={`package-select-${p.code}`}>Lihat koleksi {p.name}</Link>
        </article>
      ))}
      <div className="md:col-span-3"><PromoBar promo={promo} /></div>
    </div>
  );
}

export function TemplateCard({ item, i = 0 }: { item: CatalogItem; i?: number }) {
  return (
    <Link to={`/template/${item.slug}`} data-testid={`template-card-${item.slug}`} className="reveal group block" style={{ ["--d" as string]: i }}>
      <div className="relative overflow-hidden rounded-[26px] bg-mist">
        <img src={apiUrl(item.thumbnail_url)} alt={item.name} loading="lazy" className="aspect-[3/4] w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]" />
        <span className="glass absolute left-3 top-3 rounded-full px-3 py-1 text-[11px] font-medium uppercase tracking-[.16em]">{item.collection_name}</span>
      </div>
      <div className="mt-4 flex items-start justify-between gap-3">
        <div><h3 className="font-display text-2xl leading-tight">{item.name}</h3><p className="text-sm text-stone">{CATEGORY_LABEL[item.category_code] || item.category_code} · {item.style_tags.slice(0, 2).join(", ")}</p></div>
        <span className="mt-1 text-sm text-ember opacity-0 transition-opacity group-hover:opacity-100">Pratinjau</span>
      </div>
    </Link>
  );
}
