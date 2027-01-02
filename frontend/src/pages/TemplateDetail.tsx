import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Monitor, Smartphone } from "lucide-react";
import InvitationFrame from "../components/InvitationFrame";
import { api, apiUrl, CATEGORY_LABEL, rupiah } from "../lib/api";
import { useApp } from "../lib/app";

export default function TemplateDetail() {
  const { slug } = useParams();
  const { config } = useApp();
  const nav = useNavigate();
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState("");
  const [full, setFull] = useState(location.search.includes("preview=1"));
  const [device, setDevice] = useState<"mobile" | "desktop">("mobile");
  useEffect(() => {
    setD(null);
    api(`/api/public/catalog/${slug}`)
      .then(setD)
      .catch((e) => setErr(e.message));
  }, [slug]);
  if (err)
    return (
      <p className="p-24 text-center" data-testid="template-error">
        {err}
      </p>
    );
  if (!d) return <p className="p-24 text-center text-stone">Memuat…</p>;
  const it = d.item;
  const eligible = (config?.packages || []).filter(
    (p) => p.rank >= it.collection_rank,
  );
  return (
    <div
      className={
        full
          ? "fixed inset-0 z-50 overflow-auto bg-porcelain p-3"
          : "mx-auto grid max-w-6xl gap-12 px-6 pt-14 lg:grid-cols-[1fr_420px]"
      }
    >
      <div>
        <div className="mb-4 flex flex-wrap gap-2">
          <button
            onClick={() => setDevice("mobile")}
            className={`chip inline-flex items-center gap-2 ${device === "mobile" ? "chip-on" : "bg-white/50"}`}
            data-testid="preview-mobile-btn"
          >
            <Smartphone size={15} />
            Ponsel
          </button>
          <button
            onClick={() => setDevice("desktop")}
            className={`chip inline-flex items-center gap-2 ${device === "desktop" ? "chip-on" : "bg-white/50"}`}
            data-testid="preview-desktop-btn"
          >
            <Monitor size={15} />
            Desktop
          </button>
          <button
            className="chip ml-auto"
            onClick={() => setFull(!full)}
            data-testid="preview-fullscreen-link"
          >
            {full ? "Kembali ke detail" : "Layar penuh"}
          </button>
        </div>
        <div
          className={
            device === "mobile"
              ? "phone mx-auto w-full max-w-[390px]"
              : "overflow-hidden rounded-[24px] border border-ink/10 bg-ink p-2"
          }
        >
          <InvitationFrame
            width={device === "desktop" ? 1280 : undefined}
            src={`/api/render/theme/${it.slug}`}
            title={`Pratinjau ${it.name}`}
            className={`w-full bg-white ${device === "mobile" ? "h-[720px]" : "h-[680px] rounded-[18px]"}`}
            testId="template-live-preview"
          />
        </div>
      </div>
      <aside hidden={full} className="lg:sticky lg:top-28 lg:self-start">
        <p className="eyebrow">
          {config?.categories.find((c) => c.code === it.category_code)?.name ||
            CATEGORY_LABEL[it.category_code] ||
            it.category_code}{" "}
          · Koleksi {it.collection_name}
        </p>
        <h1 className="display mt-4 text-6xl" data-testid="template-name">
          {it.name}
        </h1>
        <p className="mt-5 text-stone">{it.description}</p>
        <div className="mt-6 flex flex-wrap gap-2">
          {(it.capabilities || [])
            .filter((k: string) => k !== "guestpass")
            .map((k: string) => (
              <span key={k} className="chip bg-white text-xs">
                {(
                  {
                    schedule: "Jadwal",
                    location: "Lokasi",
                    rsvp: "RSVP",
                    wishes: "Ucapan",
                    gift: "Hadiah",
                    music: "Musik",
                    gallery: "Galeri",
                    story: "Kisah",
                    background_photo: "Foto latar",
                  } as Record<string, string>
                )[k] || k}
                {it.optional_sections?.includes(k) ? " · opsional" : ""}
              </span>
            ))}
          {it.style_tags.map((t: string) => (
            <span key={t} className="chip bg-white/50 text-xs">
              {t}
            </span>
          ))}
        </div>
        <div className="glass mt-8 p-6">
          <p className="text-sm text-stone">Dapat digunakan dengan paket:</p>
          <div className="mt-4 grid gap-2">
            {eligible.map((p) => (
              <button
                key={p.code}
                onClick={() =>
                  nav(`/checkout?paket=${p.code}&template=${it.slug}`)
                }
                data-testid={`buy-${p.code}`}
                className="flex items-center justify-between rounded-2xl border border-ink/10 bg-white/60 px-4 py-3 text-left transition-colors hover:border-ember"
              >
                <span>
                  <b className="font-semibold">{p.name}</b>
                  {!!p.qr_enabled && (
                    <small className="block">Tiket QR personal</small>
                  )}
                  <span className="ml-2 text-xs text-stone">
                    {p.description}
                  </span>
                </span>
                <span className="text-right">
                  {p.discount > 0 && (
                    <s className="block text-xs text-stone">
                      {rupiah(p.normal_price)}
                    </s>
                  )}
                  <b>{rupiah(p.price)}</b>
                </span>
              </button>
            ))}
          </div>
        </div>
        {d.variations?.length > 0 && (
          <div className="mt-8">
            <p className="eyebrow mb-3">Variasi lain dari master yang sama</p>
            <div className="grid grid-cols-3 gap-3">
              {d.variations.map((v: any) => (
                <Link
                  key={v.slug}
                  to={`/template/${v.slug}`}
                  data-testid={`variation-${v.slug}`}
                >
                  <img
                    src={apiUrl(v.thumbnail_url)}
                    alt={v.name}
                    className="aspect-[3/4] w-full rounded-2xl object-cover"
                  />
                  <p className="mt-1 text-xs">{v.name}</p>
                </Link>
              ))}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
