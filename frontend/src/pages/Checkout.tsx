import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, rupiah } from "../lib/api";
import { useApp } from "../lib/app";

export default function Checkout() {
  const [sp] = useSearchParams();
  const { refreshConfig } = useApp();
  const pkg = sp.get("paket") || "essential";
  const template = sp.get("template") || "";
  const [quote, setQuote] = useState<any>(null);
  const [referral, setReferral] = useState(localStorage.getItem("ri_ref") || "");
  const [order, setOrder] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api(`/api/public/quote?package=${pkg}`).then(setQuote).catch((e) => setMsg(e.message)); }, [pkg]);
  const create = async () => {
    setBusy(true); setMsg("");
    try { const o = await api("/api/orders", { body: { package_code: pkg, referral_code: referral || undefined } }); setOrder(o); refreshConfig(); }
    catch (e: any) { setMsg(e.message); } finally { setBusy(false); }
  };
  const pay = async () => {
    setBusy(true); setMsg("");
    try { const r = await api<{ payment_url: string }>(`/api/orders/${order.id}/pay`, { method: "POST" }); window.location.href = r.payment_url; }
    catch (e: any) { setMsg(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="mx-auto max-w-3xl px-6 pt-16">
      <h1 className="display text-7xl">Checkout</h1>
      <div className="glass mt-10 p-8">
        {quote && (
          <div data-testid="checkout-summary">
            <p className="eyebrow">Paket</p>
            <p className="mt-2 font-display text-4xl">{quote.name}</p>
            {template && <p className="mt-1 text-sm text-stone">Template pilihan: {template}</p>}
            <dl className="mt-8 grid gap-3 text-sm">
              <div className="flex justify-between"><dt>Harga normal</dt><dd>{rupiah(quote.normal_price)}</dd></div>
              <div className="flex justify-between text-ember"><dt>Potongan harga peluncuran</dt><dd>−{rupiah(order ? order.discount : quote.discount)}</dd></div>
              <div className="flex justify-between border-t border-ink/10 pt-3 text-lg font-semibold"><dt>Total</dt><dd data-testid="checkout-total">{rupiah(order ? order.total : quote.total)}</dd></div>
            </dl>
          </div>
        )}
        {!order ? (
          <div className="mt-8 grid gap-4">
            <label><span className="label">Kode referral (opsional)</span><input className="field" value={referral} onChange={(e) => setReferral(e.target.value.toUpperCase())} data-testid="checkout-referral-input" /></label>
            <button className="btn-primary" disabled={busy || !quote} onClick={create} data-testid="checkout-create-order">Buat Pesanan</button>
            <p className="text-xs text-stone">Harga dihitung ulang di server saat pesanan dibuat. Kuota harga peluncuran dicadangkan selama batas waktu pembayaran.</p>
          </div>
        ) : (
          <div className="mt-8 grid gap-4" data-testid="checkout-order-created">
            <p className="text-sm">Nomor invoice: <b data-testid="checkout-invoice">{order.invoice_number}</b> · Status: <b>Menunggu pembayaran</b></p>
            <button className="btn-ember" disabled={busy} onClick={pay} data-testid="checkout-pay-btn">{busy ? "Menghubungkan ke DOKU…" : "Bayar dengan DOKU"}</button>
            <p className="text-sm text-stone">Sambil menunggu pembayaran, Anda dapat menyusun teks draf. Unggah media, tamu, dan publikasi aktif setelah pembayaran terverifikasi.</p>
            <Link to={`/dashboard/buat?entitlement=${encodeURIComponent(order.entitlement_id)}${template ? `&template=${encodeURIComponent(template)}` : ""}`} className="btn-ghost" data-testid="checkout-start-draft">Mulai susun draf</Link>
          </div>
        )}
        {msg && <div className="mt-6 rounded-2xl bg-ember/10 p-4 text-sm text-ember" role="alert" data-testid="checkout-message"><p>{msg}</p>{order && <Link className="mt-2 inline-block underline" to="/dashboard/riwayat">Kelola pesanan ini di riwayat pembayaran</Link>}</div>}
      </div>
    </div>
  );
}
