import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../lib/app";
import InvitationFrame from "../components/InvitationFrame";
import { PackageCards, TemplateCard } from "../components/Commerce";
import { CATEGORY_LABEL } from "../lib/api";
import { FAQS } from "./Info";

export default function Home() {
  const { catalog, config, configLoading, configError, refreshConfig } = useApp();
  const featured = useMemo(() => {
    const byMaster = new Map<string, typeof catalog[number]>();
    [...catalog].sort((a, b) => (a.category_code === "wedding" ? 0 : 1) - (b.category_code === "wedding" ? 0 : 1)).forEach((c) => { if (!byMaster.has(c.master_name)) byMaster.set(c.master_name, c); });
    return Array.from(byMaster.values());
  }, [catalog]);
  const [active, setActive] = useState(0);
  const cur = featured[active] || featured[0];
  return (
    <div className="overflow-x-clip">
      <section className="mx-auto grid max-w-6xl gap-12 px-6 pb-24 pt-16 lg:grid-cols-[1.15fr_.85fr] lg:pt-24">
        <div className="flex flex-col justify-center">
          <p className="eyebrow reveal">Undangan digital premium</p>
          <h1 className="display reveal mt-6 text-[clamp(56px,9vw,124px)]" style={{ ["--d" as string]: 1 }}>Undangan yang <em className="text-ember">bergerak</em> bersama ceritamu.</h1>
          <p className="reveal mt-8 max-w-md text-lg text-stone" style={{ ["--d" as string]: 2 }}>Pilih template, isi data acara, lalu bagikan tautan personal ke setiap tamu. Satu pembelian untuk satu undangan.</p>
          <div className="reveal mt-10 flex flex-wrap gap-3" style={{ ["--d" as string]: 3 }}>
            <Link to="/katalog" className="btn-primary" data-testid="hero-catalog-btn">Jelajahi Katalog</Link>
            <Link to="/harga" className="btn-ghost" data-testid="hero-pricing-btn">Lihat Harga</Link>
          </div>
          {featured.length > 0 && (
            <div className="reveal mt-14 flex flex-wrap gap-2" style={{ ["--d" as string]: 4 }} data-testid="hero-preview-switcher">
              {featured.map((f, i) => (
                <button key={f.slug} onClick={() => setActive(i)} data-testid={`hero-switch-${f.slug}`} className={`chip ${i === active ? "chip-on" : "bg-white/50 hover:bg-white"}`}>{f.master_name}<span className="ml-2 opacity-60">{f.collection_name}</span></button>
              ))}
            </div>
          )}
        </div>
        <div className="relative mx-auto w-full max-w-[360px]">
          <div className="absolute -inset-10 -z-10 rounded-full bg-ember/10 blur-3xl" />
          <div className="phone reveal" style={{ ["--d" as string]: 2 }}>
            {cur ? <InvitationFrame key={cur.slug} src={`/api/render/theme/${cur.slug}`} title={`Pratinjau ${cur.name}`} className="h-[640px] w-full bg-white" testId="hero-live-preview" />
              : <div className="screen flex h-[640px] flex-col items-center justify-center gap-4 bg-mist p-6 text-center text-stone"><p>{configError ? "Pratinjau belum tersedia." : configLoading ? "Memuat koleksi…" : "Koleksi akan segera hadir."}</p>{configError && <button className="btn-ghost" onClick={() => refreshConfig().catch(() => {})}>Coba lagi</button>}</div>}
          </div>
          {cur && <p className="mt-4 text-center text-sm text-stone">Pratinjau langsung: <Link to={`/template/${cur.slug}`} className="text-ink underline underline-offset-4">{cur.name}</Link></p>}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-20">
        <div className="mb-12 flex flex-wrap items-end justify-between gap-6">
          <h2 className="display max-w-xl text-6xl">Koleksi template</h2>
          <div className="flex flex-wrap gap-2">{Object.entries(CATEGORY_LABEL).map(([k, v]) => <Link key={k} to={`/katalog?kategori=${k}`} className="chip bg-white/50 hover:bg-white" data-testid={`home-category-${k}`}>{v}</Link>)}</div>
        </div>
        <div className="grid grid-cols-2 gap-x-5 gap-y-10 md:grid-cols-3">{catalog.slice(0, 6).map((c, i) => <TemplateCard key={c.slug} item={c} i={i} />)}</div>
        <div className="mt-12"><Link to="/katalog" className="btn-ghost" data-testid="home-all-templates">Lihat semua template</Link></div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-5 px-6 py-20 md:grid-cols-3">
        {[["Gratis dicoba", "Semua template dapat dipratinjau secara langsung sebelum membeli."], ["Tautan untuk setiap tamu", "Nama tamu tampil di sampul. Tamu dapat membuka tautannya berkali-kali."], ["RSVP dan ucapan", "Konfirmasi kehadiran dan ucapan tamu terkumpul di dasbor Anda."]].map(([t, d], i) => (
          <div key={t} className="glass reveal p-8" style={{ ["--d" as string]: i }}><p className="font-display text-4xl text-ember">0{i + 1}</p><h3 className="mt-6 text-lg font-semibold">{t}</h3><p className="mt-2 text-stone">{d}</p></div>
        ))}
      </section>

      <section className="mx-auto max-w-6xl px-6 py-20">
        <h2 className="display text-6xl">Cara membuat undangan</h2>
        <ol className="mt-12 grid gap-px overflow-hidden rounded-[28px] border border-ink/10 md:grid-cols-5">
          {["Pilih template", "Pilih paket", "Bayar", "Isi data acara", "Publikasikan & bagikan"].map((s, i) => (
            <li key={s} className="bg-white/40 p-6"><span className="text-xs text-stone">Langkah {i + 1}</span><p className="mt-8 font-display text-2xl">{s}</p></li>
          ))}
        </ol>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-20" id="harga">
        <h2 className="display mb-12 text-6xl">Tiga paket, satu undangan.</h2>
        {config && <PackageCards packages={config.packages} promo={config.promotion} />}
      </section>

      <section className="mx-auto max-w-6xl px-6 py-20">
        <div className="glass-dark grid gap-8 p-10 md:grid-cols-[1.4fr_1fr] md:p-14">
          <div><p className="eyebrow text-porcelain/60">Program Referral</p><h2 className="display mt-4 text-5xl">Bagikan kode Anda, dapatkan komisi dari setiap pembelian.</h2></div>
          <div className="flex flex-col justify-end gap-4"><p className="text-porcelain/70">Setiap akun otomatis memiliki kode referral. Satu program untuk semua pengguna.</p><Link to="/referral" className="btn-ember self-start" data-testid="home-referral-btn">Pelajari Referral</Link></div>
        </div>
      </section>

      <section className="mx-auto max-w-3xl px-6 py-20">
        <h2 className="display mb-10 text-6xl">Pertanyaan umum</h2>
        {FAQS.slice(0, 4).map(([q, a]) => <details key={q} className="border-b border-ink/10 py-5"><summary className="cursor-pointer text-lg">{q}</summary><p className="mt-3 text-stone">{a}</p></details>)}
      </section>
    </div>
  );
}

