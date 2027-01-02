import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, apiUrl, rupiah } from "../lib/api";
import { useApp } from "../lib/app";

export default function Checkout() {
  const [sp] = useSearchParams();
  const { refreshConfig, user, catalog, config } = useApp();
  const pkg = sp.get("paket") || "essential";
  const template = sp.get("template") || "";
  const [quote, setQuote] = useState<any>(null);
  const [referral, setReferral] = useState(
    user?.referred_by || localStorage.getItem("ri_ref") || "",
  );
  const [order, setOrder] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [coupon, setCoupon] = useState("");
  const keySlot = `ri_checkout:v2:${user?.id}:${pkg}:${template}:${coupon}:${referral}`;
  const [now, setNow] = useState(Date.now());
  const [showCodes, setShowCodes] = useState(!!referral);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const expires = order?.expires_at
    ? Math.max(0, Math.floor((order.expires_at - now) / 1000))
    : 0;
  const countdown =
    Math.floor(expires / 60) + ":" + String(expires % 60).padStart(2, "0");
  const lock = useRef(false);
  const tier = config?.packages.find((p) => p.code === pkg);
  const chosen = catalog.find((c) => c.slug === template);
  useEffect(() => {
    let alive = true;
    setQuote(null);
    setOrder(null);
    setMsg("");
    api(`/api/public/quote?package=${encodeURIComponent(pkg)}`)
      .then((r) => {
        if (alive) setQuote(r);
      })
      .catch((e) => {
        if (alive) setMsg(e.message);
      });
    return () => {
      alive = false;
    };
  }, [pkg, template]);
  const resetCheckout = () => {
    sessionStorage.removeItem(keySlot);
    setOrder(null);
    setMsg("");
  };

  const unavailable =
    !tier ||
    tier.design_count === 0 ||
    (!!template && (!chosen || chosen.collection_rank > tier.rank));
  const create = async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMsg("");
    try {
      const key = sessionStorage.getItem(keySlot) || crypto.randomUUID();
      sessionStorage.setItem(keySlot, key);
      const o = await api("/api/orders", {
        body: {
          package_code: pkg,
          coupon_code: coupon || undefined,
          theme_slug: template || undefined,
          referral_code: referral || undefined,
          checkout_key: key,
        },
      });
      setOrder(o);
      if (o.id && template)
        sessionStorage.setItem("ri_order_theme:" + o.id, template);
      refreshConfig().catch(() => {});
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const pay = async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMsg("");
    try {
      const r = await api<{ payment_url: string }>(
        `/api/orders/${order.id}/pay`,
        { method: "POST" },
      );
      sessionStorage.setItem("ri_return_order", order.id);
      window.location.href = r.payment_url;
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto max-w-3xl px-6 pt-16">
      <Link
        to={template ? "/template/" + encodeURIComponent(template) : "/katalog"}
        className="text-sm underline text-ember"
      >
        Kembali ke pilihan desain
      </Link>
      <h1 className="display mt-4 text-4xl sm:text-6xl">Tinjau pesananmu</h1>
      <p className="mt-3 text-stone">
        Pastikan paket, desain, dan total pembayaran sudah sesuai sebelum
        melanjutkan ke QRIS.
      </p>
      <div className="glass mt-8 p-5 sm:p-8">
        {quote && (
          <div data-testid="checkout-summary">
            <ol
              aria-label="Tahapan pemesanan"
              className="mb-6 grid grid-cols-3 gap-1 text-xs"
            >
              {["Pilih desain", "Tinjau pesanan", "Pembayaran"].map((v, i) => (
                <li
                  key={v}
                  className={
                    "border-t-2 pt-2 " +
                    (i <= (order ? 2 : 1)
                      ? "border-ember text-ember font-semibold"
                      : "border-mist text-stone")
                  }
                >
                  {i + 1}. {v}
                </li>
              ))}
            </ol>
            <p className="eyebrow">Paket</p>
            <p className="mt-2 font-display text-4xl">{quote.name}</p>
            {chosen && (
              <div className="mt-4 flex items-center gap-4 border border-ink/10 rounded-xl p-3">
                <img
                  src={apiUrl(chosen.thumbnail_url)}
                  alt={chosen.name}
                  className="w-20 h-20 rounded-lg object-cover"
                />
                <div>
                  <p className="text-xs text-stone">Desain dipilih</p>
                  <p className="font-semibold">{chosen.name}</p>
                  <p className="text-sm text-stone">{chosen.collection_name}</p>
                </div>
              </div>
            )}
            {tier && (
              <p className="text-sm mt-3 text-stone">
                {tier.active_days ?? 180} hari sejak terbit ·{" "}
                {(tier.guest_limit ?? 1000).toLocaleString("id-ID")} tamu ·{" "}
                {tier.qr_enabled ? "Tiket QR personal" : "Tanpa tiket QR"}
              </p>
            )}
            <dl className="mt-8 grid gap-3 text-sm">
              <div className="flex justify-between">
                <dt>Harga normal</dt>
                <dd>{rupiah(order?.normal_price ?? quote.normal_price)}</dd>
              </div>
              <div className="flex justify-between text-ember">
                <dt>
                  {order && coupon
                    ? "Potongan kupon"
                    : "Potongan harga peluncuran"}
                </dt>
                <dd>−{rupiah(order ? order.discount : quote.discount)}</dd>
              </div>
              <div className="flex justify-between border-t border-ink/10 pt-3 text-lg font-semibold">
                <dt>{order ? "Total pembayaran" : "Estimasi total"}</dt>
                <dd data-testid="checkout-total">
                  {rupiah(order ? order.total : quote.total)}
                </dd>
              </div>
            </dl>
          </div>
        )}
        {!order ? (
          <div className="mt-8 grid gap-4">
            <button
              type="button"
              className="text-left text-sm font-semibold text-ember underline"
              onClick={() => setShowCodes(!showCodes)}
              aria-expanded={showCodes}
            >
              {showCodes
                ? "Sembunyikan kode promo"
                : "Punya kupon atau kode referral?"}
            </button>
            {showCodes && (
              <>
                <label>
                  <span className="label">Kupon (opsional)</span>
                  <input
                    className="field"
                    value={coupon}
                    maxLength={32}
                    onChange={(e) =>
                      setCoupon(e.target.value.trim().toUpperCase())
                    }
                  />
                  <small>
                    Kupon dihitung dari harga normal. Periksa total akhir
                    setelah pesanan dibuat dan sebelum membayar.
                  </small>
                </label>
                <label>
                  <span className="label">Kode referral (opsional)</span>
                  <input
                    className="field"
                    value={referral}
                    onChange={(e) => setReferral(e.target.value.toUpperCase())}
                    data-testid="checkout-referral-input"
                  />
                </label>
              </>
            )}
            <div className="rounded-xl border border-ink/10 p-4 text-sm">
              <p className="font-semibold">Metode pembayaran · QRIS</p>
              <p className="mt-1 text-stone">
                Bayar melalui aplikasi bank atau dompet digital yang mendukung
                QRIS di halaman DOKU.
              </p>
            </div>
            <button
              className="btn-primary"
              disabled={
                unavailable || busy || !quote || quote.orders_enabled === false
              }
              onClick={create}
              data-testid="checkout-create-order"
            >
              {busy ? "Membuat pesanan…" : "Konfirmasi pesanan"}
            </button>
            {config && unavailable && (
              <p role="alert">
                Desain ini belum tersedia untuk paket pilihanmu.{" "}
                <Link to="/katalog" className="underline">
                  Kembali ke katalog
                </Link>
              </p>
            )}
            {quote?.orders_enabled === false && (
              <p role="status" className="text-sm text-stone">
                Pembelian belum dibuka. Anda tetap dapat melihat katalog dan
                mencoba template.
              </p>
            )}
            <Link
              to="/dashboard/riwayat"
              className="text-center text-sm underline"
            >
              Lihat pesanan sebelumnya
            </Link>
            <p className="text-xs text-stone">
              Harga dihitung ulang di server saat pesanan dibuat. Kuota harga
              peluncuran dicadangkan selama batas waktu pembayaran.
            </p>
          </div>
        ) : (
          <div className="mt-8 grid gap-4" data-testid="checkout-order-created">
            <p className="text-sm font-medium text-ember">
              {order.status === "paid"
                ? "Pembayaran terverifikasi"
                : order.expires_at > now && order.status === "pending"
                  ? "Pesanan siap dibayar"
                  : "Periksa status pesanan"}
            </p>
            <p className="text-sm">
              Nomor invoice:{" "}
              <b data-testid="checkout-invoice">{order.invoice_number}</b> ·
              Status:{" "}
              <b>
                {order.status === "paid"
                  ? "Lunas"
                  : order.status === "cancelled"
                    ? "Dibatalkan"
                    : order.status === "expired" || order.expires_at <= now
                      ? "Kedaluwarsa / perlu verifikasi"
                      : "Menunggu pembayaran"}
              </b>
            </p>
            {(!order.status || order.status === "pending") &&
              order.expires_at > now && (
                <>
                  <div className="flex items-center justify-between rounded-xl bg-mist/40 p-4 text-sm">
                    <span>Batas pembayaran</span>
                    <strong aria-label="Sisa waktu pembayaran">
                      {countdown}
                    </strong>
                  </div>
                  <button
                    className="btn-ember"
                    disabled={busy}
                    onClick={pay}
                    data-testid="checkout-pay-btn"
                  >
                    {busy
                      ? "Menghubungkan ke DOKU…"
                      : "Bayar " + rupiah(order.total) + " dengan QRIS"}
                  </button>
                  <p className="text-xs text-stone">
                    Setelah membayar, kembali ke RyneInvite. Status diverifikasi
                    melalui DOKU, bukan dari bukti transfer manual.
                  </p>
                </>
              )}
            {(!order.status || order.status === "pending") &&
              order.expires_at > now && (
                <>
                  <p className="text-sm text-stone">
                    Sambil menunggu pembayaran, Anda dapat menyusun teks draf.
                    Unggah media, tamu, dan publikasi aktif setelah pembayaran
                    terverifikasi.
                  </p>
                  <Link
                    to={`/dashboard/buat?entitlement=${encodeURIComponent(order.entitlement_id)}${template ? `&template=${encodeURIComponent(template)}` : ""}`}
                    className="btn-ghost"
                    data-testid="checkout-start-draft"
                  >
                    Mulai susun draf
                  </Link>
                </>
              )}
            {order.status === "paid" && (
              <Link to="/dashboard" className="btn-primary">
                Buka undangan saya
              </Link>
            )}
            <Link
              to={"/dashboard/riwayat?order=" + encodeURIComponent(order.id)}
              className="btn-ghost"
            >
              Lihat status pembelian
            </Link>
            {["paid", "cancelled", "expired"].includes(order.status) && (
              <button className="btn-ghost" onClick={resetCheckout}>
                Buat pembelian baru
              </button>
            )}
          </div>
        )}
        {msg && (
          <div
            className="mt-6 rounded-2xl bg-ember/10 p-4 text-sm text-ember"
            role="alert"
            data-testid="checkout-message"
          >
            <p>{msg}</p>
            {order && (
              <Link
                className="mt-2 inline-block underline"
                to="/dashboard/riwayat"
              >
                Kelola pesanan ini di riwayat pembayaran
              </Link>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
