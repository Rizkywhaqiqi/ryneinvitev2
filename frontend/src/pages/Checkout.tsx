import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, rupiah } from "../lib/api";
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
  const keySlot = `ri_checkout:${user?.id}:${pkg}:${coupon}:${referral}`;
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
      <h1 className="display text-5xl sm:text-7xl">Checkout</h1>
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
            {template && (
              <p className="mt-1 text-sm text-stone">
                Template pilihan: {chosen?.name || template}
              </p>
            )}
            {tier && (
              <p className="text-sm mt-3 text-stone">
                {tier.active_days ?? 180} hari sejak terbit ·{" "}
                {tier.guest_limit ?? 1000} tamu ·{" "}
                {tier.qr_enabled
                  ? (tier.qr_limit ?? 10000) + " tiket QR"
                  : "Tanpa tiket QR"}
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
                <dt>Total</dt>
                <dd data-testid="checkout-total">
                  {rupiah(order ? order.total : quote.total)}
                </dd>
              </div>
            </dl>
          </div>
        )}
        {!order ? (
          <div className="mt-8 grid gap-4">
            <label>
              <span className="label">Kupon (opsional)</span>
              <input
                className="field"
                value={coupon}
                maxLength={32}
                onChange={(e) => setCoupon(e.target.value.trim().toUpperCase())}
              />
              <small>
                Kupon dihitung dari harga normal. Periksa total akhir setelah
                pesanan dibuat dan sebelum membayar.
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
            <button
              className="btn-primary"
              disabled={
                unavailable || busy || !quote || quote.orders_enabled === false
              }
              onClick={create}
              data-testid="checkout-create-order"
            >
              {busy ? "Membuat pesanan…" : "Buat atau lanjutkan pesanan"}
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
            <p className="text-sm">
              Nomor invoice:{" "}
              <b data-testid="checkout-invoice">{order.invoice_number}</b> ·
              Status:{" "}
              <b>
                {order.status === "paid"
                  ? "Lunas"
                  : order.status === "cancelled"
                    ? "Dibatalkan"
                    : order.status === "expired" ||
                        order.expires_at <= Date.now()
                      ? "Kedaluwarsa / perlu verifikasi"
                      : "Menunggu pembayaran"}
              </b>
            </p>
            {(!order.status || order.status === "pending") &&
              order.expires_at > Date.now() && (
                <button
                  className="btn-ember"
                  disabled={busy}
                  onClick={pay}
                  data-testid="checkout-pay-btn"
                >
                  {busy ? "Menghubungkan ke DOKU…" : "Bayar dengan DOKU"}
                </button>
              )}
            {(!order.status || order.status === "pending") &&
              order.expires_at > Date.now() && (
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
            <Link to="/dashboard/riwayat" className="btn-ghost">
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
