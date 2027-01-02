import { useState, useRef } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { useApp } from "../lib/app";
import { apiUrl } from "../lib/api";
import { PackageCards, TemplateCard } from "../components/Commerce";
import { FAQS } from "./Info";

function Showcase() {
  const { catalog: items, config } = useApp();
  const catalog = [...items].sort(
    (a, b) =>
      Number(!!b.featured) - Number(!!a.featured) ||
      Number(b.category_code === "wedding" && b.collection === "essential") -
        Number(a.category_code === "wedding" && a.collection === "essential"),
  );
  const [index, set] = useState(0);
  const x = useRef(0),
    swipe = useRef(false);
  const count = catalog.length;
  if (!count) return null;
  const active = index % count;
  const move = (offset: number) => set((active + offset + count) % count);
  const offsets =
    count >= 5
      ? [-2, -1, 0, 1, 2]
      : count >= 3
        ? [-1, 0, 1]
        : count === 2
          ? [0, 1]
          : [0];
  return (
    <div
      role="region"
      aria-label="Pratinjau koleksi"
      data-testid="hero-preview-switcher"
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") move(1);
        if (e.key === "ArrowLeft") move(-1);
      }}
    >
      <div
        className="showcase"
        onTouchStart={(e) => {
          x.current = e.touches[0].clientX;
          swipe.current = false;
        }}
        onTouchEnd={(e) => {
          const dx = e.changedTouches[0].clientX - x.current;
          if (Math.abs(dx) > 42) {
            swipe.current = true;
            move(dx < 0 ? 1 : -1);
          }
        }}
        onClickCapture={(e) => {
          if (swipe.current && e.detail) {
            e.preventDefault();
            e.stopPropagation();
            swipe.current = false;
          }
        }}
        onPointerDown={() => (swipe.current = false)}
      >
        {offsets.map((o) => {
          const item = catalog[(active + count + o) % count];
          const img = (
            <img
              key={item.slug}
              src={apiUrl(item.thumbnail_url)}
              alt={item.name}
              draggable={false}
              fetchPriority={o === 0 ? "high" : "auto"}
            />
          );
          return o === 0 ? (
            <Link
              key={o}
              className="center"
              to={"/template/" + item.slug + "?preview=1"}
              aria-label={"Buka pratinjau " + item.name}
            >
              {img}
              <span className="cover-title">
                <small>
                  {
                    config?.categories.find(
                      (c) => c.code === item.category_code,
                    )?.name
                  }
                </small>
                {item.name}
              </span>
            </Link>
          ) : (
            <button
              key={o}
              className={"side " + (Math.abs(o) > 1 ? "far" : "")}
              onClick={() => move(o)}
              aria-label={"Pilih " + item.name}
            >
              {img}
            </button>
          );
        })}
      </div>
      <div className="flex gap-5 items-center justify-center">
        {count > 1 && (
          <button
            className="rail-control"
            onClick={() => move(-1)}
            aria-label="Sebelumnya"
          >
            <ChevronLeft />
          </button>
        )}
        <Link
          className="inline-flex items-center justify-center gap-1.5 font-display text-lg text-mist hover:underline"
          aria-live="polite"
          to={"/template/" + catalog[active].slug + "?preview=1"}
        >
          Buka pratinjau{" "}
          <ArrowUpRight
            size={17}
            strokeWidth={1.8}
            aria-hidden="true"
            className="shrink-0"
          />
        </Link>
        {count > 1 && (
          <button
            className="rail-control"
            onClick={() => move(1)}
            aria-label="Berikutnya"
          >
            <ChevronRight />
          </button>
        )}
      </div>
    </div>
  );
}
export default function Home() {
  const { config, catalog } = useApp();
  return (
    <>
      <section className="hero">
        <h1>
          Undangan digital <em>untuk ceritamu.</em>
        </h1>
        <p className="mt-4 text-sm sm:text-base px-5">
          Pilih desain, sesuaikan isi, lalu bagikan tautan personal ke setiap
          tamu.
        </p>
        <Showcase />
        <div className="mt-6 flex justify-center gap-2 flex-wrap">
          <Link
            className="btn bg-mist text-ember hover:bg-porcelain"
            to="/katalog"
            data-testid="hero-catalog-btn"
          >
            Jelajahi katalog <ArrowRight size={17} />
          </Link>
          <Link
            className="btn border border-mist/60 hover:bg-white/10"
            to="/harga"
            data-testid="hero-pricing-btn"
          >
            Lihat harga
          </Link>
        </div>
      </section>
      <section className="wrap py-14">
        <div className="mb-7 flex justify-between gap-5 flex-wrap items-end">
          <h2 className="display">Koleksi pilihan</h2>
          <div className="flex flex-wrap gap-2">
            {config?.categories.map((c) => (
              <Link
                className="chip"
                key={c.code}
                to={"/katalog?kategori=" + c.code}
              >
                {c.name}
              </Link>
            ))}
          </div>
        </div>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {catalog.slice(0, 3).map((c) => (
            <TemplateCard key={c.slug} item={c} />
          ))}
        </div>
        <Link className="btn-ghost mt-6" to="/katalog">
          Semua desain <ArrowRight size={16} />
        </Link>
      </section>
      <section id="cara-kerja" className="bg-mist/60 py-14">
        <div className="wrap">
          <h2 className="display">Cara membuat undangan</h2>
          <ol className="mt-8 grid gap-7 md:grid-cols-3">
            {[
              [
                "Pilih desain dan paket",
                "Coba pratinjau, bandingkan fitur, lalu bayar melalui DOKU.",
              ],
              [
                "Isi detail acara",
                "Atur jadwal, foto, lokasi, dan musik. Periksa hasilnya sebelum terbit.",
              ],
              [
                "Undang tamu",
                "Terbitkan undangan, bagikan tautan melalui WhatsApp, lalu pantau RSVP dan ucapan di dasbor.",
              ],
            ].map(([h, d], i) => (
              <li key={h} className="border-t border-ember/40 pt-4">
                <h3 className="font-semibold text-ember">
                  {i + 1}. {h}
                </h3>
                <p className="mt-2 leading-relaxed text-sm">{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <section className="wrap py-14" id="harga">
        <h2 className="display mb-8">Paket undangan</h2>
        {config && (
          <PackageCards packages={config.packages} promo={config.promotion} />
        )}
        <Link className="btn-ghost mt-5" to="/harga">
          Bandingkan semua fitur
        </Link>
      </section>
      <section className="mx-auto max-w-3xl px-5">
        <h2 className="display mb-4">Pertanyaan umum</h2>
        {FAQS.slice(0, 4).map(([q, a]) => (
          <details className="border-b border-mist py-5" key={q}>
            <summary className="font-semibold text-ember">{q}</summary>
            <p className="mt-3">{a}</p>
          </details>
        ))}
        <Link className="btn-primary mt-8" to="/faq">
          Pusat bantuan
        </Link>
      </section>
    </>
  );
}
