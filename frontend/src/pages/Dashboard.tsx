import Workspace from "../components/Workspace";
import { Assignments } from "../components/GuestTools";
import { Wallet, Extra, useOffers } from "../components/Operations";
import Support from "../components/Support";
import { useEffect, useRef, useState } from "react";
import {
  Link,
  NavLink,
  Route,
  Routes,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  api,
  apiUrl,
  CATEGORY_LABEL,
  dateID,
  PACKAGE_RANK,
  rupiah,
} from "../lib/api";
import { useApp } from "../lib/app";

const STATUS: Record<string, string> = {
  draft: "Draf",
  published: "Terbit",
  unpublished: "Disembunyikan",
  expired: "Kedaluwarsa",
  pending: "Menunggu pembayaran",
  active: "Aktif",
  paid: "Lunas",
  cancelled: "Dibatalkan",
  refunded: "Dikembalikan",
};

export default function Dashboard() {
  return (
    <Workspace>
      <Routes>
        <Route index element={<MyInvitations />} />
        <Route path="petugas" element={<Assignments />} />
        <Route path="buat" element={<Create />} />
        <Route
          path="referral"
          element={
            <>
              <Referral />
              <Wallet />
            </>
          }
        />
        <Route path="riwayat" element={<Orders />} />
        <Route path="akun" element={<Account />} />
        <Route path="bantuan" element={<Support />} />
      </Routes>
    </Workspace>
  );
}

function MyInvitations() {
  const offers = useOffers();
  const { config } = useApp();
  const [busy, setBusy] = useState("");
  const remove = async (i: any) => {
    if (
      window.prompt(
        "Undangan dan media akan dihapus. Hak pembelian tidak kembali. Untuk melanjutkan, ketik " +
          i.slug,
      ) !== i.slug
    )
      return;
    setBusy(i.id);
    try {
      await api("/api/invitations/" + i.id, { method: "DELETE" });
      load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };
  const [items, setItems] = useState<any[] | null>(null);
  const [error, setError] = useState("");
  const load = () => {
    setError("");
    api("/api/invitations")
      .then((r) => setItems(r.items))
      .catch((e) => setError(e.message));
  };
  useEffect(load, []);
  if (error)
    return (
      <div className="glass p-6">
        <p role="alert">{error}</p>
        <button className="btn-ghost mt-4" onClick={load}>
          Coba lagi
        </button>
      </div>
    );
  if (!items) return <p className="text-stone">Memuat…</p>;
  if (!items.length)
    return (
      <div className="glass p-10 text-center" data-testid="no-invitations">
        <p className="font-display text-3xl">Belum ada undangan</p>
        <p className="mt-2 text-stone">
          Pilih template dan paket untuk memulai.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Link to="/katalog" className="btn-primary">
            Pilih Template
          </Link>
          <Link to="/dashboard/buat" className="btn-ghost">
            Gunakan hak undangan
          </Link>
        </div>
      </div>
    );
  return (
    <>
      <div className="stats">
        {[
          ["Undangan", items.length],
          ["Tamu terdaftar", "guest_count"],
          ["Konfirmasi hadir", "attending"],
          ["Check-in", "checkin_count"],
        ].map(([label, key]) => (
          <div key={label}>
            {label}
            <strong>
              {typeof key === "number"
                ? key
                : items.reduce((n, i) => n + Number(i[key] || 0), 0)}
            </strong>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {items.map((i) => {
          const expired =
            i.active_until && Number(i.active_until) <= Date.now();
          const live =
            !expired &&
            i.status === "published" &&
            i.entitlement_status === "active";
          const url = `${location.origin}/u/${i.slug}?v=${i.published_revision || 1}`;
          return (
            <article
              key={i.id}
              className="glass grid grid-cols-[auto_1fr] min-w-0 gap-4 p-4 sm:p-6"
              data-testid={`invitation-card-${i.id}`}
            >
              <div className="relative h-32 w-20 sm:h-40 sm:w-28 overflow-hidden rounded-2xl bg-mist grid place-items-center">
                <span className="font-display text-4xl text-ember">
                  {i.title?.[0]}
                </span>
                {i.thumbnail_url && (
                  <img
                    onError={(e) => (e.currentTarget.hidden = true)}
                    src={apiUrl(i.thumbnail_url)}
                    alt=""
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="eyebrow">
                  {config?.categories.find((c) => c.code === i.category_code)
                    ?.name ||
                    CATEGORY_LABEL[i.category_code] ||
                    i.category_code}{" "}
                  · {i.package_code}
                </p>
                <h3 className="mt-1 truncate font-display text-2xl">
                  {i.title}
                </h3>
                <p className="mt-1 text-sm">
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs ${live ? "bg-pine text-white" : "bg-mist"}`}
                    data-testid={`invitation-status-${i.id}`}
                  >
                    {i.entitlement_status === "revoked"
                      ? "Hak dibatalkan"
                      : expired
                        ? "Kedaluwarsa"
                        : STATUS[i.status]}
                  </span>
                  {i.entitlement_status === "pending" && (
                    <span className="ml-2 text-xs text-ember">
                      Menunggu pembayaran
                    </span>
                  )}
                </p>
                <p className="mt-1 text-xs text-stone">
                  {i.theme_name} ·{" "}
                  {i.active_until
                    ? "Berlaku hingga " + dateID(i.active_until)
                    : "Masa aktif dimulai saat terbit"}
                </p>
                <p className="mt-2 text-xs text-stone">
                  Diperbarui {dateID(i.updated_at)}
                </p>
              </div>
              <dl className="col-span-2 grid grid-cols-3 gap-2 rounded-xl bg-porcelain py-3 text-center">
                {[
                  ["Tamu", i.guest_count],
                  ["Hadir", i.attending],
                  ["Ucapan", i.wish_count],
                ].map(([label, count]) => (
                  <div key={label}>
                    <dt className="text-xs text-stone">{label}</dt>
                    <dd className="text-xl font-semibold tabular-nums">
                      {count}
                    </dd>
                  </div>
                ))}
              </dl>
              {i.qr_enabled === 1 && (
                <div className="col-span-2 grid gap-2">
                  <div className="flex justify-between text-xs">
                    <b>Check-in</b>
                    <span>
                      {i.checkin_count} / {i.qr_limit ?? 10000} tiket
                    </span>
                  </div>
                  <progress
                    aria-label="Tiket dipindai"
                    className="w-full h-2"
                    value={i.checkin_count}
                    max={Math.max(1, i.qr_limit ?? 10000)}
                  />
                </div>
              )}
              <div className="col-span-2 flex flex-wrap gap-2 items-center border-t pt-4 text-sm">
                {i.entitlement_status !== "revoked" && (
                  <Link
                    to={`/editor/${i.id}`}
                    className="chip chip-on"
                    data-testid={`invitation-edit-${i.id}`}
                  >
                    Edit & pratinjau
                  </Link>
                )}

                {i.entitlement_status === "active" ? (
                  <Link
                    to={`/tamu/${i.id}`}
                    className="chip bg-white/60"
                    data-testid={`invitation-guests-${i.id}`}
                  >
                    Kelola tamu
                  </Link>
                ) : (
                  <Link to="/dashboard/riwayat" className="chip bg-white/60">
                    Status pembayaran
                  </Link>
                )}
                {i.qr_enabled === 1 &&
                  !expired &&
                  i.entitlement_status === "active" && (
                    <Link
                      className="chip chip-on"
                      to={"/tamu/" + i.id + "?tab=qr"}
                    >
                      Tiket QR & check-in
                    </Link>
                  )}
                {expired && i.entitlement_status === "active" && (
                  <Link
                    to={"/dashboard/bantuan?perpanjang=" + i.id}
                    className="chip"
                  >
                    Ajukan perpanjangan
                  </Link>
                )}
                {live && (
                  <a
                    className="chip bg-white/60"
                    href={`https://wa.me/?text=${encodeURIComponent(url)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid={`invitation-share-${i.id}`}
                  >
                    Bagikan
                  </a>
                )}
                <Extra inv={i} offers={offers} />
                <details className="w-full">
                  <summary className="cursor-pointer text-xs text-stone py-2">
                    Detail & opsi lainnya
                  </summary>
                  <p className="text-xs text-stone">
                    Kapasitas {i.guest_limit ?? 1000} tamu{" "}
                    {i.published_at &&
                      "· Terbit pertama " +
                        dateID(i.published_at) +
                        " · Revisi " +
                        i.published_revision}
                  </p>
                  <button
                    className="text-ember py-2 underline"
                    disabled={!!busy}
                    onClick={() => remove(i)}
                  >
                    Hapus undangan permanen
                  </button>
                </details>
              </div>
            </article>
          );
        })}
      </div>
    </>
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
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api("/api/me/entitlements")
      .then((r) => {
        const free = r.items.filter((e: any) => !e.invitation_id);
        setEnts(free);
        if (free[0])
          setEnt(
            free.find((e: any) => e.id === sp.get("entitlement"))?.id ||
              free[0].id,
          );
      })
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  }, []);
  const sel = ents.find((e) => e.id === ent);
  const allowed = catalog.filter(
    (c) =>
      sel && c.collection_rank <= (sel.rank || PACKAGE_RANK[sel.package_code]),
  );
  const create = async () => {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      const r = await api("/api/invitations", {
        body: { entitlement_id: ent, theme_slug: theme, title },
      });
      nav(`/editor/${r.id}`);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  if (loading)
    return (
      <p role="status" className="text-stone">
        Memuat hak undangan…
      </p>
    );
  if (err && !ents.length)
    return (
      <div className="glass p-6" role="alert">
        {err}{" "}
        <button className="btn-ghost" onClick={() => location.reload()}>
          Coba lagi
        </button>
      </div>
    );
  if (!ents.length)
    return (
      <div className="glass p-10" data-testid="no-entitlements">
        <p className="font-display text-3xl">
          Belum ada hak undangan yang tersedia
        </p>
        <p className="mt-2 text-stone">
          Setiap pembelian paket memberikan satu hak undangan.
        </p>
        <Link className="btn-primary mt-6" to="/harga">
          Pilih Paket
        </Link>
      </div>
    );
  return (
    <div className="glass grid gap-6 p-8">
      <label>
        <span className="label">Hak undangan</span>
        <select
          className="field"
          value={ent}
          onChange={(e) => setEnt(e.target.value)}
          data-testid="create-entitlement"
        >
          {ents.map((e) => (
            <option key={e.id} value={e.id}>
              {e.package_name} · {STATUS[e.status]} · {dateID(e.created_at)}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className="label">Judul undangan</span>
        <input
          className="field"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Contoh: Pernikahan Raka & Sekar"
          data-testid="create-title"
        />
      </label>
      <div>
        <span className="label">Template (sesuai paket)</span>
        <div className="grid grid-cols-3 gap-3 md:grid-cols-6">
          {!allowed.length && sel && (
            <p className="col-span-full">
              Belum ada desain untuk paket ini.{" "}
              <Link to="/dashboard/bantuan" className="underline">
                Hubungi bantuan
              </Link>
            </p>
          )}
          {allowed.map((c) => (
            <button
              key={c.slug}
              onClick={() => setTheme(c.slug)}
              data-testid={`create-theme-${c.slug}`}
              className={`rounded-2xl p-1 text-left ${theme === c.slug ? "ring-2 ring-ember" : ""}`}
            >
              <img
                src={apiUrl(c.thumbnail_url)}
                alt=""
                className="aspect-[3/4] w-full rounded-xl object-cover"
              />
              <p className="mt-1 text-xs">{c.name}</p>
            </button>
          ))}
        </div>
      </div>
      {err && (
        <p className="text-sm text-ember" data-testid="create-error">
          {err}
        </p>
      )}
      <button
        className="btn-primary justify-self-start"
        disabled={busy || !ent || !allowed.some((c) => c.slug === theme)}
        onClick={create}
        data-testid="create-submit"
      >
        Buat & Mulai Personalisasi
      </button>
    </div>
  );
}

function Referral() {
  const { user } = useApp();
  const [stats, setStats] = useState<any>();
  const [msg, setMsg] = useState("");
  useEffect(() => {
    api("/api/me/referrals")
      .then((r) => setStats(r.stats))
      .catch(() => setStats(null));
  }, []);
  if (!user?.referral_code)
    return <p>Kode referral belum tersedia untuk akun ini.</p>;
  const link = `${location.origin}/daftar?ref=${user?.referral_code}`;
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <div className="glass p-8">
        <p className="eyebrow">Kode referral Anda</p>
        <p className="mt-3 font-display text-5xl" data-testid="referral-code">
          {user?.referral_code}
        </p>
        <p
          className="mt-6 break-all text-sm text-stone"
          data-testid="referral-link"
        >
          {link}
        </p>
        <button
          className="btn-ghost mt-4"
          onClick={() =>
            navigator.clipboard
              .writeText(link)
              .then(() => setMsg("Tautan disalin"))
              .catch(() => setMsg("Salin tautan di atas secara manual."))
          }
          data-testid="referral-copy"
        >
          Salin tautan
        </button>
        <p role="status">{msg}</p>
      </div>
      <div className="glass p-8">
        <p className="eyebrow">Kinerja referral</p>
        <p className="mt-4 text-2xl">
          {stats === null
            ? "Data gagal dimuat"
            : stats
              ? stats.paid + " lunas dari " + stats.total + " pesanan"
              : "Memuat…"}
        </p>
        <p className="mt-3 text-stone">
          Jumlah pesanan dengan kode Anda, termasuk pesanan yang dibatalkan.
          Saldo dan pencairan tersedia di bawah.
        </p>
      </div>
    </div>
  );
}

function Orders() {
  const [sp] = useSearchParams();
  const focusId =
    sp.get("order") || sessionStorage.getItem("ri_return_order") || "";
  const returned =
    sp.get("returned") === "1" ||
    (!!focusId && sessionStorage.getItem("ri_return_order") === focusId);
  const didCheck = useRef("");
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const [items, setItems] = useState<any[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const load = () =>
    api("/api/me/orders")
      .then((r) => {
        setItems(r.items);
        setError("");
      })
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);
  const pay = async (id: string) => {
    setBusy(id);
    setError("");
    setNotice("");
    try {
      const r = await api<{ payment_url: string }>(`/api/orders/${id}/pay`, {
        method: "POST",
      });
      sessionStorage.setItem("ri_return_order", id);
      location.assign(r.payment_url);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };
  const check = async (id: string) => {
    setBusy(id);
    setError("");
    setNotice("");
    try {
      const r = await api<{ status: string }>(`/api/orders/${id}/status`, {
        method: "POST",
      });
      await load();
      setNotice(
        r.status === "success" || r.status === "paid"
          ? "Pembayaran berhasil diverifikasi."
          : r.status === "expired"
            ? "DOKU mengonfirmasi pembayaran kedaluwarsa. Anda dapat memesan ulang."
            : "Status pembayaran belum final. Paket belum diaktifkan.",
      );
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };
  const focused = items?.find((o) => o.id === focusId);
  useEffect(() => {
    if (
      !returned ||
      !focused ||
      focused.status !== "pending" ||
      !focused.payment_status ||
      didCheck.current === focusId
    )
      return;
    didCheck.current = focusId;
    // Only reconcile a returned, authenticated order. Backend validates provider signature.
    check(focusId);
  }, [returned, focused?.id, focused?.status, focused?.payment_status]);
  useEffect(() => {
    if (!returned || focused?.status !== "pending" || !focused.payment_status)
      return;
    let ticks = 0;
    const t = setInterval(() => {
      if (++ticks <= 12) load();
      else clearInterval(t);
    }, 5000);
    return () => clearInterval(t);
  }, [returned, focused?.id, focused?.status, focused?.payment_status]);
  useEffect(() => {
    if (
      focused &&
      focused.status !== "pending" &&
      sessionStorage.getItem("ri_return_order") === focusId
    )
      sessionStorage.removeItem("ri_return_order");
  }, [focused?.status, focusId]);
  const cancel = async (id: string) => {
    if (
      !window.confirm(
        "Batalkan pesanan ini? Hak undangan dari pesanan ini ikut dibatalkan.",
      )
    )
      return;
    setBusy(id);
    setError("");
    setNotice("");
    try {
      await api(`/api/orders/${id}/cancel`, { method: "POST" });
      await load();
      setNotice("Pesanan dibatalkan.");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };
  return (
    <div className="glass p-3 sm:p-5">
      {focused && (
        <div
          className="m-3 rounded-2xl border border-ember/20 bg-mist/40 p-5"
          role="status"
        >
          <h2 className="font-display text-2xl text-ember">
            {focused.status === "paid"
              ? "Pembayaran berhasil"
              : focused.status === "pending"
                ? "Pembayaran belum terverifikasi"
                : STATUS[focused.status] || focused.status}
          </h2>
          <p className="mt-2 text-sm">
            {focused.invoice_number} · {rupiah(focused.total)}
          </p>
          <p className="mt-2 text-sm text-stone">
            {focused.status === "paid"
              ? "Pembayaran telah dikonfirmasi. Kamu dapat melanjutkan membuat atau mengedit undangan."
              : focused.status === "pending"
                ? "Jika sudah membayar, tunggu konfirmasi atau periksa status pembayaran. Jangan bayar ulang sebelum status jelas."
                : "Lihat rincian pesanan dan opsi yang tersedia di bawah."}
          </p>
        </div>
      )}
      {items && focusId && !focused && (
        <p className="p-3 text-sm text-stone">
          Pesanan tidak ditemukan di akun ini. Periksa akun yang digunakan saat
          checkout.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3">
        <span className="text-sm text-stone">
          Paket aktif setelah pembayaran terverifikasi.
        </span>
        <button
          className="btn-ghost"
          disabled={!!busy}
          onClick={() => {
            setNotice("");
            load();
          }}
        >
          Muat ulang riwayat
        </button>
      </div>
      {error && (
        <p className="p-3 text-ember" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="p-3 text-stone" role="status">
          {notice}
        </p>
      )}
      <div className="grid gap-3" data-testid="orders-table">
        {(items
          ? [...items].sort(
              (a, b) => Number(b.id === focusId) - Number(a.id === focusId),
            )
          : []
        ).map((o) => {
          const pending = o.status === "pending";
          const timedOut = o.expires_at <= now;
          const hasPayment = !!o.payment_status;
          const linkReady = Number(o.payment_link_ready) === 1;
          const canPay =
            pending &&
            !timedOut &&
            (!hasPayment ||
              o.payment_status === "created" ||
              (o.payment_status === "pending" && linkReady));
          const needsCheck = pending && hasPayment;
          const status =
            pending && timedOut
              ? hasPayment
                ? "Perlu verifikasi DOKU"
                : "Kedaluwarsa"
              : pending && o.payment_status === "created" && !linkReady
                ? "Tautan belum tersedia"
                : STATUS[o.status] || o.status;
          return (
            <article
              key={o.id}
              className="grid gap-4 rounded-2xl border border-ink/10 bg-white/35 p-4 sm:grid-cols-[1fr_auto] sm:items-center"
            >
              <div className="min-w-0">
                <p className="text-xs break-all text-stone">
                  {o.invoice_number} · {dateID(o.created_at)}
                </p>
                <p className="mt-2 text-lg font-medium capitalize">
                  {o.service === "qr"
                    ? "Tambahan " + o.quantity + " tiket"
                    : o.service === "renew"
                      ? "Perpanjangan " +
                        o.quantity +
                        " hari · terbitkan ulang setelah lunas"
                      : o.package_code}{" "}
                  <span className="ml-2 font-normal">{rupiah(o.total)}</span>
                </p>
                <p className="mt-2 text-sm">
                  <span className="rounded-full bg-mist px-3 py-1">
                    {status}
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2 sm:justify-end">
                {canPay && (
                  <button
                    className="btn-ghost"
                    disabled={!!busy}
                    onClick={() => pay(o.id)}
                  >
                    {busy === o.id
                      ? "Memproses…"
                      : !hasPayment
                        ? "Bayar"
                        : linkReady
                          ? "Lanjut bayar"
                          : "Pulihkan pembayaran"}
                  </button>
                )}
                {pending && !hasPayment && (
                  <button
                    className="btn-ghost"
                    disabled={!!busy}
                    onClick={() => cancel(o.id)}
                  >
                    Batalkan
                  </button>
                )}
                {o.status === "paid" && (
                  <Link
                    className="btn-primary"
                    to={
                      o.service
                        ? "/dashboard"
                        : o.invitation_id
                          ? "/editor/" + encodeURIComponent(o.invitation_id)
                          : o.entitlement_id
                            ? "/dashboard/buat?entitlement=" +
                              encodeURIComponent(o.entitlement_id) +
                              (sessionStorage.getItem("ri_order_theme:" + o.id)
                                ? "&template=" +
                                  encodeURIComponent(
                                    sessionStorage.getItem(
                                      "ri_order_theme:" + o.id,
                                    )!,
                                  )
                                : "")
                            : "/dashboard"
                    }
                  >
                    {o.service
                      ? "Undangan saya"
                      : o.invitation_id
                        ? "Edit undangan"
                        : "Buat undangan"}
                  </Link>
                )}
                {needsCheck && (
                  <button
                    className="btn-ghost"
                    disabled={!!busy}
                    onClick={() => check(o.id)}
                  >
                    Periksa status pembayaran
                  </button>
                )}
                {(o.status === "expired" ||
                  (pending && timedOut && !hasPayment)) && (
                  <Link className="underline" to="/harga">
                    Pesan ulang
                  </Link>
                )}
              </div>
              <details className="sm:col-span-2 border-t pt-3 text-sm">
                <summary className="cursor-pointer">Rincian tagihan</summary>
                <dl className="grid grid-cols-[1fr_auto] gap-2 mt-4">
                  <dt>Harga paket</dt>
                  <dd>{rupiah(o.subtotal)}</dd>
                  <dt>Potongan {o.promo_applied ? "promo" : ""}</dt>
                  <dd>−{rupiah(o.discount_total)}</dd>
                  <dt>Total</dt>
                  <dd>{rupiah(o.total)}</dd>
                  <dt>{o.paid_at ? "Dibayar" : "Batas bayar"}</dt>
                  <dd>
                    {new Date(o.paid_at || o.expires_at).toLocaleString(
                      "id-ID",
                    )}
                  </dd>
                </dl>
                <button
                  className="btn-ghost mt-4"
                  onClick={(e) => {
                    const a = e.currentTarget.closest("article");
                    a?.classList.add("invoice-print");
                    window.print();
                    a?.classList.remove("invoice-print");
                  }}
                >
                  Cetak atau simpan PDF
                </button>
              </details>
            </article>
          );
        })}
      </div>
      {!items && !error && (
        <p role="status" className="p-6 text-stone">
          Memuat pembelian…
        </p>
      )}
      {items?.length === 0 && (
        <p className="p-6 text-stone">
          Belum ada pembelian.{" "}
          <Link className="underline" to="/katalog">
            Lihat template
          </Link>
        </p>
      )}
    </div>
  );
}

function Account() {
  const { user, refresh } = useApp();
  const [f, setF] = useState({
    name: user?.name || "",
    phone: user?.phone || "",
    current_password: "",
    new_password: "",
  });
  const [msg, setMsg] = useState("");
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    setMsg("");
    try {
      await api("/api/auth/profile", {
        method: "PUT",
        body: {
          name: f.name,
          phone: f.phone,
          ...(f.new_password
            ? {
                current_password: f.current_password,
                new_password: f.new_password,
              }
            : {}),
        },
      });
      setMsg("Tersimpan");
      setF((p) => ({ ...p, current_password: "", new_password: "" }));
      await refresh();
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="glass grid max-w-lg gap-4 p-8">
      <p className="text-sm text-stone">{user?.email}</p>
      {user?.has_password === false && (
        <p className="text-sm text-stone">
          Akun masuk dengan Google. Kelola kata sandi melalui akun Google Anda.
        </p>
      )}
      {(["name", "phone", "current_password", "new_password"] as const)
        .filter((k) => user?.has_password !== false || !k.includes("password"))
        .map((k) => (
          <label key={k}>
            <span className="label">
              {
                {
                  name: "Nama",
                  phone: "Telepon",
                  current_password: "Kata sandi saat ini",
                  new_password: "Kata sandi baru",
                }[k]
              }
            </span>
            <input
              className="field"
              type={k.includes("password") ? "password" : "text"}
              value={f[k]}
              onChange={(e) => setF({ ...f, [k]: e.target.value })}
              data-testid={`account-${k}`}
            />
          </label>
        ))}
      <button
        className="btn-primary justify-self-start"
        disabled={saving}
        onClick={save}
        data-testid="account-save"
      >
        Simpan
      </button>
      {msg && (
        <p role="status" className="text-sm" data-testid="account-msg">
          {msg}
        </p>
      )}
    </div>
  );
}
