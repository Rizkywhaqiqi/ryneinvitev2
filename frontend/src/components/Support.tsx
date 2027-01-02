import { useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, dateID } from "../lib/api";

export default function Support({ admin = false }: { admin?: boolean }) {
  const [sp, params] = useSearchParams();
  const renew = sp.get("perpanjang");
  const [items, set] = useState<any[]>([]),
    [question, write] = useState(""),
    [busy, lock] = useState(false),
    [msg, note] = useState("");
  const url = admin ? "/api/admin/support" : "/api/me/support";
  const load = () =>
    api(url)
      .then((r) => set(r.items))
      .catch((e) => note(e.message));
  useEffect(() => {
    load();
  }, [admin]);
  return (
    <div className="grid gap-4 grid-cols-1 max-w-3xl">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-2xl">
          {admin ? "Kotak masuk" : "Pusat bantuan"}
        </h2>
        <button className="chip" onClick={load}>
          Muat ulang
        </button>
      </div>
      {!admin && (
        <form
          className="glass p-5 grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            lock(true);
            note("");
            try {
              await api(url, {
                body: { message: question, invitation_id: renew },
              });
              note("Pengajuan terkirim. Jawaban akan muncul di halaman ini.");
              params({});
              write("");
              await load();
            } catch (e: any) {
              note(e.message);
            } finally {
              lock(false);
            }
          }}
        >
          <label>
            {renew ? "Ajukan perpanjangan" : "Pertanyaan untuk tim RyneInvite"}
            <textarea
              className="field mt-2"
              required
              maxLength={1200}
              rows={4}
              value={question}
              onChange={(e) => write(e.target.value)}
              placeholder={
                renew
                  ? "Tuliskan tanggal acara dan tambahan waktu yang diperlukan."
                  : "Tuliskan kendala atau nomor tagihan. Jangan sertakan kata sandi atau kode OTP."
              }
            />
          </label>
          {renew && (
            <p className="text-sm">
              Pengajuan ditinjau admin. Tidak ada transaksi otomatis. Setelah
              disetujui, terbitkan kembali undangan dari editor.
            </p>
          )}
          <div className="flex gap-3 items-center">
            <button className="btn-primary" disabled={busy || !question.trim()}>
              Kirim pengajuan
            </button>
            <Link className="underline" to={renew ? "/dashboard" : "/faq"}>
              {renew ? "Batal" : "Lihat FAQ"}
            </Link>
          </div>
        </form>
      )}
      <p role="status">{msg}</p>
      {items.map((t) => (
        <article key={t.id} className="glass grid gap-3 p-5">
          <p className="text-sm text-stone">
            {dateID(t.created_at)} ·{" "}
            {t.resolved_at ? "Selesai" : "Menunggu jawaban"}{" "}
            {admin && " · " + t.email}
            {admin &&
              t.active_until &&
              " · Aktif hingga " + dateID(t.active_until)}
          </p>
          {t.invitation_id && (
            <h3 className="font-semibold">Perpanjangan · {t.title}</h3>
          )}
          <p className="whitespace-pre-line">{t.message}</p>
          {t.reply ? (
            <div className="bg-porcelain p-4 rounded-xl">
              <strong>Tim RyneInvite · {dateID(t.resolved_at)}</strong>
              <p className="whitespace-pre-line">{t.reply}</p>
              {t.extension_days > 0 && (
                <p>
                  Tambahan {t.extension_days} hari.{" "}
                  {!admin && (
                    <Link
                      className="underline"
                      to={"/editor/" + t.invitation_id}
                    >
                      Buka editor untuk menerbitkan kembali
                    </Link>
                  )}
                </p>
              )}
            </div>
          ) : (
            admin && (
              <form
                className="grid gap-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (busy) return;
                  const form = new FormData(e.currentTarget);
                  const extension_days = Number(form.get("days") || 0);
                  if (
                    extension_days &&
                    !confirm(
                      "Tambahkan " +
                        extension_days +
                        " hari tanpa penagihan untuk " +
                        t.title +
                        "? Tindakan ini dicatat dan pengajuan ditutup.",
                    )
                  )
                    return;
                  lock(true);
                  note("");
                  try {
                    await api(url + "/" + t.id, {
                      method: "PUT",
                      body: { reply: form.get("reply"), extension_days },
                    });
                    await load();
                    note("Jawaban tersimpan.");
                  } catch (e: any) {
                    note(e.message);
                  } finally {
                    lock(false);
                  }
                }}
              >
                <label>
                  Jawaban
                  <textarea
                    className="field"
                    name="reply"
                    required
                    maxLength={1200}
                  />
                </label>
                {t.invitation_id && (
                  <label>
                    Tambahan hari tanpa biaya (0 untuk menutup tanpa
                    memperpanjang)
                    <input
                      type="number"
                      min={0}
                      max={3650}
                      defaultValue={0}
                      className="field"
                      name="days"
                      required
                    />
                  </label>
                )}
                <button
                  disabled={busy}
                  className="btn-primary justify-self-start"
                >
                  Jawab dan tutup
                </button>
              </form>
            )
          )}
        </article>
      ))}
    </div>
  );
}
