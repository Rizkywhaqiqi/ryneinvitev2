import { Link } from "react-router-dom";
import { Check } from "lucide-react";
import { useApp } from "../lib/app";
import {
  apiUrl,
  rupiah,
  type CatalogItem,
  type Pkg,
  type Promo,
} from "../lib/api";

export function PromoBar({ promo }: { promo?: Promo }) {
  return promo?.active ? (
    <p
      className="text-center text-sm text-stone mt-5"
      data-testid="promo-remaining"
    >
      Penawaran peluncuran · Tersisa {promo.remaining.toLocaleString("id-ID")}{" "}
      dari {promo.quota.toLocaleString("id-ID")} undangan.
    </p>
  ) : null;
}
export function PackageCards({
  packages,
  promo,
}: {
  packages: Pkg[];
  promo?: Promo;
}) {
  return (
    <>
      <div className="grid gap-5 md:grid-cols-3">
        {packages.map((p) => {
          const highlight = p.code === "alive";
          const positioning: Record<
            string,
            { tagline: string; description: string; access: string }
          > = {
            essential: {
              tagline: "Simply Beautiful.",
              description:
                "Undangan digital yang sederhana, elegan, dan penuh karakter.",
              access: "Koleksi desain Essential",
            },
            alive: {
              tagline: "Bring Your Moments to Life.",
              description:
                "Undangan ekspresif dengan desain premium dan pengelolaan tamu yang praktis.",
              access: "Semua fitur Essential + koleksi Alive",
            },
            story: {
              tagline: "Every Moment Tells a Story.",
              description:
                "Ceritakan momen istimewamu melalui desain eksklusif dan lebih personal.",
              access: "Semua fitur Alive + koleksi Story",
            },
          };
          const copy = positioning[p.code];
          const features = [
            copy?.access || p.description,
            "Personalisasi undangan",
            "Tautan tamu personal",
            "RSVP, ucapan dan doa",
            "Dasbor pengelolaan undangan",
          ];
          if (p.qr_enabled)
            features.push(
              "Tiket QR personal & check-in",
              "Akses petugas penerima tamu",
              "Pemantauan kehadiran",
            );
          if (p.music_upload) features.push("Unggah musik pilihan sendiri");
          if (p.storage_mb)
            features.push(p.storage_mb + " MB penyimpanan media");
          if (p.active_days)
            features.push("Masa aktif " + p.active_days + " hari");
          return (
            <article
              key={p.code}
              data-testid={"package-card-" + p.code}
              className={
                "flex flex-col p-6 lg:p-8 " +
                (highlight ? "glass-dark shadow-lg" : "glass text-ember")
              }
            >
              <h3 className="font-display text-3xl font-semibold">{p.name}</h3>
              <p className="text-sm mt-2 font-medium">
                {copy?.tagline || p.description}
              </p>
              {highlight && (
                <span className="self-start mt-3 rounded-full bg-mist/20 px-3 py-1 text-xs">
                  Pilihan serbaguna
                </span>
              )}
              <p className="text-sm mt-3 leading-relaxed min-h-[3.5rem]">
                {copy?.description}
              </p>
              <p
                className="mt-6 font-display text-[clamp(1.6rem,3vw,2.4rem)] font-semibold"
                data-testid={"package-price-" + p.code}
              >
                {rupiah(p.price)}
              </p>
              <p className="text-xs mt-1">
                {p.discount > 0 && (
                  <s className="mr-2">{rupiah(p.normal_price)}</s>
                )}
                per undangan
              </p>
              <ul
                className={
                  "my-6 text-sm grid gap-3 " + (highlight ? "" : "text-ink")
                }
              >
                {features.map((f) => (
                  <li key={f} className="flex gap-2">
                    <Check className="shrink-0" size={17} />
                    {f}
                  </li>
                ))}
              </ul>
              <Link
                to={
                  p.design_count === 0 ? "/katalog" : "/katalog?akses=" + p.code
                }
                className={
                  "btn mt-auto " +
                  (highlight
                    ? "bg-mist text-ember hover:bg-white"
                    : "btn-ghost")
                }
                data-testid={"package-select-" + p.code}
              >
                {p.design_count === 0
                  ? "Koleksi segera hadir · Lihat katalog"
                  : "Jelajahi " + p.name}
              </Link>
            </article>
          );
        })}
      </div>
      <PromoBar promo={promo} />
    </>
  );
}
export function TemplateCard({ item }: { item: CatalogItem; i?: number }) {
  const { config } = useApp();
  const pkg = config?.packages.find((p) => p.code === item.collection);
  const cat = config?.categories.find((c) => c.code === item.category_code);
  const url = "/template/" + item.slug;
  return (
    <article
      data-testid={"template-card-" + item.slug}
      className="glass !p-0 flex flex-col overflow-hidden"
    >
      <Link className="relative group block overflow-hidden bg-mist" to={url}>
        <img
          src={apiUrl(item.thumbnail_url)}
          loading="lazy"
          alt={item.name}
          className="aspect-[5/4] w-full object-cover group-hover:scale-105 transition-transform duration-500"
        />
        <span className="absolute top-3 left-3 rounded-full bg-mist px-3 py-1 text-xs text-ember font-semibold">
          {item.collection_name}
        </span>
        <span className="absolute top-3 right-3 bg-white px-2.5 py-1 text-xs rounded-full text-ember">
          {cat?.name || item.category_code}
        </span>
      </Link>
      <div className="p-4 flex flex-col flex-1">
        <h3 className="font-display font-semibold text-xl text-ember">
          <Link to={url}>{item.name}</Link>
        </h3>
        <p className="text-xs text-stone mt-2 mb-4">
          {item.style_tags.join(" · ")}
        </p>
        {pkg && (
          <div className="mt-auto border-t border-mist pt-3 flex items-center justify-between text-xs text-stone">
            Mulai dari{" "}
            <strong className="font-display text-lg text-ember">
              {rupiah(pkg.price)}
            </strong>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2 mt-3">
          <Link to={url + "?preview=1"} className="btn-ghost px-1 text-xs">
            Pratinjau
          </Link>
          <Link to={url} className="btn-primary px-1 text-xs">
            Lihat detail
          </Link>
        </div>
      </div>
    </article>
  );
}
