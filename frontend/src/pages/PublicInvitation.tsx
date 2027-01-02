import { useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { QrCode, Download, CheckCircle2, X } from "lucide-react";
import InvitationFrame from "../components/InvitationFrame";
import { api } from "../lib/api";

type Ticket = {
  accent?: string;
  pass: string;
  guest: { name: string; pax: number };
  title: string;
  checked_at?: string;
};
function Personal({ slug, token }: { slug: string; token?: string }) {
  const [ticket, store] = useState<Ticket | null>(null),
    [img, image] = useState(""),
    [msg, note] = useState(""),
    [zoom, enlarge] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const sequence = useRef(0);
  const code = ticket?.pass;
  const used = ticket?.checked_at;
  useEffect(() => {
    let active = true;
    image("");
    if (code && !used)
      import("qrcode-generator")
        .then(({ default: make }) => {
          const qr = make(0, "M");
          qr.addData("RI:" + code);
          qr.make();
          if (active) image(qr.createDataURL(10, 40));
        })
        .catch(() => {
          if (active) note("QR gagal dibuat. Tunjukkan kode kepada petugas.");
        });
    return () => {
      active = false;
    };
  }, [code, used]);
  async function refresh() {
    if (!token) return;
    const n = ++sequence.current;
    try {
      const r = await api(
        "/api/public/inv/" + slug + "/guest?to=" + encodeURIComponent(token),
      );
      if (n !== sequence.current) return;
      store(r.pass ? r : null);
      note("");
    } catch {
      if (n !== sequence.current) return;
      note("Status belum diperbarui. Periksa koneksi internet.");
    }
  }
  useEffect(() => {
    if (!token) return;
    const visible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", visible);
    return () => document.removeEventListener("visibilitychange", visible);
  }, [token, slug]);
  function open() {
    if (!dialog.current) return;
    dialog.current.showModal();
    void refresh();
  }
  return (
    <>
      <InvitationFrame
        src={"/api/render/inv/" + slug}
        title="Undangan"
        live={{
          slug,
          guestToken: token,
          onTicket: (t) => {
            if (!sequence.current) store(t);
          },
          openTicket: open,
        }}
        className="fixed inset-0 h-full w-full border-0 bg-white"
        testId="public-invitation-frame"
      />
      {ticket && (
        <>
          <button
            type="button"
            className="fixed z-50 right-3 top-[calc(env(safe-area-inset-top)+1rem)] inline-flex items-center gap-2 bg-[#242120] text-white text-sm px-4 py-3 rounded-full shadow-lg"
            onClick={open}
          >
            {used ? <CheckCircle2 size={18} /> : <QrCode size={18} />}
            {used ? "Sudah masuk" : "Tiket QR"}
          </button>
          <dialog
            ref={dialog}
            onClose={() => enlarge(false)}
            aria-label="Tiket masuk"
            className="m-auto w-[min(92vw,420px)] max-h-[92dvh] overflow-auto rounded-3xl text-center bg-white text-[#282220]"
          >
            <div
              style={{
                borderTop:
                  "6px solid " +
                  (/^#[a-f0-9]{6}$/i.test(ticket.accent || "")
                    ? ticket.accent
                    : "#b99768"),
              }}
              className="bg-[#252e2b] text-white p-5 relative"
            >
              <button
                aria-label="Tutup tiket"
                className="absolute right-2 top-2 p-2"
                onClick={() => dialog.current?.close()}
              >
                <X size={20} />
              </button>
              <p className="text-xs uppercase tracking-[.22em]">Tiket masuk</p>
              <h2 className="font-display text-3xl mt-2 px-4 [overflow-wrap:anywhere]">
                {ticket.title}
              </h2>
            </div>
            <div className="p-4 grid grid-cols-1 gap-2 justify-items-center [overflow-wrap:anywhere]">
              <strong className="max-w-full break-words">
                {ticket.guest.name}
              </strong>
              <p>Untuk {ticket.guest.pax} orang</p>
              {used ? (
                <div className="bg-emerald-50 text-emerald-900 rounded-xl p-5">
                  <CheckCircle2 className="mx-auto mb-2" />
                  Sudah check-in
                  <br />
                  {new Date(used).toLocaleString("id-ID")}
                </div>
              ) : (
                <>
                  {img && (
                    <>
                      <button
                        className={zoom ? "w-full" : "max-w-full"}
                        aria-label={zoom ? "Perkecil QR" : "Perbesar QR"}
                        onClick={() => enlarge(!zoom)}
                      >
                        <img
                          src={img}
                          alt="Kode QR check-in"
                          className={zoom ? "w-full" : "w-56 max-w-full"}
                        />
                      </button>
                      <small className="text-stone">
                        {zoom
                          ? "Ketuk untuk memperkecil"
                          : "Ketuk QR untuk memperbesar"}
                      </small>
                      <a
                        className="btn-primary"
                        download="tiket-ryne.gif"
                        href={img}
                      >
                        <Download size={16} />
                        Simpan QR
                      </a>
                    </>
                  )}
                  <p className="mt-2 text-xs">
                    Tunjukkan hanya kepada petugas acara.
                  </p>
                  <details className="text-sm">
                    <summary className="cursor-pointer">
                      Kode untuk input manual
                    </summary>
                    <code className="break-all">{code}</code>
                  </details>
                </>
              )}
              {msg && <p role="alert">{msg}</p>}
              <button onClick={refresh} className="underline py-2 text-sm">
                Perbarui status
              </button>
            </div>
          </dialog>
        </>
      )}
    </>
  );
}
export default function PublicInvitation() {
  const { slug = "" } = useParams(),
    [sp] = useSearchParams(),
    token = sp.get("to") || undefined;
  return <Personal key={slug + ":" + token} slug={slug} token={token} />;
}
