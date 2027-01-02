import { useEffect, useState } from "react";
import { api, dateID, rupiah } from "../lib/api";
import { useNavigate } from "react-router-dom";

const offerName = (o: any) =>
  o.service === "qr"
    ? o.quantity + " tiket QR tambahan"
    : o.quantity + " hari perpanjangan";
const portal = "/api/me/commerce";
export function useOffers() {
  const [offers, set] = useState<any[]>([]);
  useEffect(() => {
    api(portal)
      .then((r) => set(r.offers))
      .catch(() => set([]));
  }, []);
  return offers;
}
export function Extra({ inv, offers }: { inv: any; offers: any[] }) {
  const nav = useNavigate(),
    [busy, lock] = useState(false),
    [msg, note] = useState("");
  const expired = inv.active_until && inv.active_until <= Date.now();
  if (inv.entitlement_status !== "active") return null;
  return (
    <>
      {offers
        .filter((o) =>
          o.service === "qr"
            ? !!inv.qr_enabled &&
              !expired &&
              (inv.qr_limit ?? 10000) + o.quantity <=
                Math.min(10000, inv.guest_limit ?? 1000)
            : expired,
        )
        .map((o) => (
          <button
            key={o.service}
            className="chip"
            disabled={busy}
            onClick={async () => {
              if (
                !confirm(
                  "Buat tagihan untuk " +
                    inv.title +
                    " · " +
                    offerName(o) +
                    " seharga " +
                    rupiah(o.amount) +
                    "?" +
                    (expired ? " Terbitkan ulang setelah lunas." : ""),
                )
              )
                return;
              lock(true);
              note("");
              try {
                await api("/api/orders", {
                  body: {
                    package_code: inv.package_code,
                    service: o.service,
                    expected_amount: o.amount,
                    expected_quantity: o.quantity,
                    invitation_id: inv.id,
                    checkout_key: crypto.randomUUID(),
                  },
                });
                nav("/dashboard/riwayat");
              } catch (e: any) {
                note(e.message);
              } finally {
                lock(false);
              }
            }}
          >
            {offerName(o)} · {rupiah(o.amount)}
          </button>
        ))}
      <span role="status">{msg}</span>
    </>
  );
}
const captions: Record<string, string> = {
  requested: "Menunggu pemeriksaan",
  paid: "Dibayar",
  rejected: "Ditolak",
  commission_available: "Komisi penjualan",
  withdrawal: "Pengajuan pencairan",
  withdrawal_reversal: "Saldo dikembalikan",
  commission_void: "Pembatalan komisi",
};
function usePanel(path: string) {
  const [d, set] = useState<any>(),
    [msg, note] = useState(""),
    [busy, lock] = useState(false);
  const load = () =>
    api(path)
      .then(set)
      .catch((e) => note(e.message));
  useEffect(() => {
    void load();
  }, [path]);
  async function send(body: any, url = path) {
    if (busy) return;
    lock(true);
    note("");
    try {
      await api(url, { body });
      note("Perubahan tercatat.");
      await load();
      return true;
    } catch (e: any) {
      note(e.message);
    } finally {
      lock(false);
    }
  }
  return { d, msg, busy, send };
}
export function Wallet() {
  const { d, msg, busy, send } = usePanel(portal);
  if (!d) return <p>{msg || "Memuat saldo…"}</p>;
  const balance = d.totals.balance;
  return (
    <section className="mt-6 grid gap-4 md:grid-cols-2">
      <article className="glass p-6">
        <p className="eyebrow">Saldo komisi</p>
        <h2 className="font-display text-4xl my-3">{rupiah(balance)}</h2>
        <p className="text-sm">
          {d.totals.percent
            ? d.totals.percent +
              "% dari nilai bersih transaksi referral baru yang lunas."
            : "Komisi belum diaktifkan untuk akun ini."}
        </p>
        {balance > 0 && (
          <form
            className="grid mt-4 gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = e.currentTarget,
                b = Object.fromEntries(new FormData(f));
              if (
                confirm(
                  "Ajukan pencairan " +
                    rupiah(+b.amount) +
                    " ke rekening yang diisi?",
                ) &&
                (await send({ ...b, amount: +b.amount }, "/api/me/withdraw"))
              )
                f.reset();
            }}
          >
            <label>
              Nominal (Rp)
              <input
                className="field"
                name="amount"
                type="number"
                required
                min={1}
                max={balance}
              />
            </label>
            {["bank", "holder", "account"].map((k, i) => (
              <label key={k}>
                {["Bank", "Atas nama", "Nomor rekening"][i]}
                <input
                  className="field"
                  required
                  name={k}
                  maxLength={120}
                  pattern={i === 2 ? "[0-9]{5,30}" : undefined}
                />
              </label>
            ))}
            <button disabled={busy} className="btn-primary">
              Ajukan pencairan
            </button>
            <small>
              Saldo ditahan selama pengajuan diperiksa. Transfer dilakukan oleh
              admin.
            </small>
          </form>
        )}
        <p role="status">{msg}</p>
      </article>
      <article className="glass p-6">
        <h2 className="font-display text-3xl">Mutasi & pencairan</h2>
        {d.history.map((r: any, i: number) => (
          <p className="border-b py-3 text-sm" key={i}>
            {dateID(r.created_at)} · {rupiah(r.amount)} · {captions[r.status]}{" "}
            {r.receipt}
          </p>
        ))}
        {!d.ledger.length && (
          <p className="mt-3 text-stone">Belum ada transaksi komisi.</p>
        )}
        {d.ledger.map((r: any, i: number) => (
          <div className="flex justify-between gap-2 py-3 text-sm" key={i}>
            <span>
              {captions[r.entry_type]}
              <small className="block">{dateID(r.created_at)}</small>
            </span>
            <strong>{rupiah(r.amount)}</strong>
          </div>
        ))}
      </article>
    </section>
  );
}
export function Operations() {
  const { d, msg, busy, send } = usePanel("/api/admin/commerce");
  if (!d) return <p role="status">{msg || "Memuat pengaturan…"}</p>;
  return (
    <div className="space-y-5">
      <h2 className="font-display text-4xl">Penjualan & mitra</h2>
      {d.cleanup>0&&<button className="btn-ghost" disabled={busy} onClick={()=>send({action:"cleanup"})}>Ulangi penghapusan media tertunda ({d.cleanup})</button>}
      <p className="text-stone">
        Perubahan berlaku untuk pesanan baru. Tarif dan penawaran hanya aktif
        setelah disimpan.
      </p>
      <p role="status" className="text-ember">
        {msg}
      </p>
      <div className="grid gap-4 lg:grid-cols-3">
        {["coupon", "rate", "offer"].map((action, i) => (
          <article key={action} className="glass min-w-0 p-5">
            <h3 className="font-display text-3xl">
              {["Kupon", "Komisi mitra", "Layanan tambahan"][i]}
            </h3>
            <p className="my-3 text-sm">
              {
                [
                  "Satu kali per akun. Dihitung dari harga normal tanpa promo atau referral.",
                  "Masukkan email akun. Nilai 0 menonaktifkan komisi baru.",
                  "Perpanjangan untuk undangan kedaluwarsa. Tambahan QR hanya tersedia jika kuota akhir tidak melebihi kapasitas tamu.",
                ][i]
              }
            </p>
            <form
              className="grid gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const f = e.currentTarget,
                  b = Object.fromEntries(new FormData(f));
                if (
                  confirm("Simpan pengaturan untuk " + b.key + "?") &&
                  (await send({
                    action,
                    key: b.key,
                    value: +b.value,
                    quantity: Number(b.quantity || 0),
                  }))
                )
                  f.reset();
              }}
            >
              {i === 2 ? (
                <select name="key" className="field" aria-label="Layanan">
                  <option value="renew">Perpanjangan</option>
                  <option value="qr">Kuota QR</option>
                </select>
              ) : (
                <label>
                  {i ? "Email mitra" : "Kode kupon"}
                  <input
                    className="field"
                    type={i ? "email" : "text"}
                    name="key"
                    required
                  />
                </label>
              )}
              <label>
                {["Diskon (%)", "Komisi (%)", "Harga (Rp)"][i]}
                <input
                  className="field"
                  required
                  type="number"
                  name="value"
                  min={i === 1 ? 0 : 1}
                  max={[99, 100, 100000000][i]}
                />
              </label>
              {i !== 1 && (
                <label>
                  {i ? "Jumlah hari atau tiket" : "Kuota total"}
                  <input
                    className="field"
                    required
                    type="number"
                    name="quantity"
                    min={1}
                    max={i ? 3650 : 100000}
                  />
                </label>
              )}
              <button className="btn-primary" disabled={busy}>
                Simpan
              </button>
            </form>
            <ul className="max-h-64 overflow-auto mt-4 text-sm">
              {[d.coupons, d.rates, d.offers][i].map((r: any, j: number) => (
                <li key={j} className="border-t py-3 break-words">
                  {i === 0
                    ? r.code +
                      " · " +
                      r.discount_value +
                      (r.discount_type === "percent" ? "%" : " Rp") +
                      " · " +
                      r.used +
                      "/" +
                      (r.total_limit ?? "∞")
                    : i === 1
                      ? r.email + " · " + r.percent + "%"
                      : offerName(r) + " · " + rupiah(r.amount)}
                  {i !== 1 &&
                    (r.active || r.enabled ? (
                      <button
                        className="chip"
                        disabled={busy}
                        onClick={() =>
                          send({
                            action: i ? "disable" : "pause",
                            key: r.service || r.code,
                          })
                        }
                      >
                        Nonaktifkan
                      </button>
                    ) : (
                      " · Nonaktif"
                    ))}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      <section className="glass p-6">
        <h3 className="font-display text-3xl">Pencairan komisi</h3>
        <p className="text-sm mt-2">
          Verifikasi rekening dan transfer secara terpisah. Tombol pencatatan
          tidak mengirim uang.
        </p>
        {!d.requests.length && (
          <p className="mt-4">Tidak ada pengajuan tertunda.</p>
        )}
        {d.requests.map((r: any) => (
          <div className="border-t mt-4 py-3" key={r.id}>
            <b>
              {r.email} · {rupiah(r.amount)}
            </b>
            <p>
              {dateID(r.created_at)} · {r.bank_json.bank} ·{" "}
              {r.bank_json.account} · {r.bank_json.holder}
            </p>
            <button
              className="btn-ghost"
              disabled={busy}
              onClick={() =>
                confirm("Tolak dan kembalikan saldo?") &&
                send({ action: "reject", key: r.id })
              }
            >
              Tolak
            </button>
            <button
              className="btn-primary"
              disabled={busy}
              onClick={() => {
                const receipt = prompt(
                  "Referensi transfer bank yang telah selesai",
                );
                if (
                  receipt &&
                  confirm(
                    "Catat transfer " + rupiah(r.amount) + " sebagai selesai?",
                  )
                )
                  send({ action: "paid", key: r.id, receipt });
              }}
            >
              Catat transfer selesai
            </button>
          </div>
        ))}
      </section>
    </div>
  );
}
