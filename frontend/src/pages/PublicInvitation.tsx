import { useState, useRef, useEffect } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import InvitationFrame from "../components/InvitationFrame";
function Pass({ code }: { code: string }) {
  const [img, set] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    let current = true;
    import("qrcode-generator")
      .then(({ default: make }) => {
        const qr = make(0, "M");
        qr.addData("RI:" + code);
        qr.make();
        if (current) set(qr.createDataURL(8, 32));
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [code]);
  return (
    <>
      <button
        type="button"
        className="btn-primary fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] shadow-md"
        onClick={() => dialog.current?.showModal()}
      >
        Tiket QR
      </button>
      <dialog
        className="m-auto max-w-[90vw] rounded-2xl p-6 text-center"
        aria-label="Tiket masuk"
        ref={dialog}
      >
        <h2 className="text-xl font-semibold">Tiket masuk</h2>
        {img && <img className="mx-auto" alt="Kode QR check-in" src={img} />}
        <p className="font-mono break-all text-sm">{code}</p>
        <p className="text-sm mt-2">Tunjukkan hanya kepada petugas acara.</p>
        <button
          className="mt-4 btn-primary"
          onClick={() => dialog.current?.close()}
        >
          Tutup
        </button>
      </dialog>
    </>
  );
}
export default function PublicInvitation() {
  const { slug = "" } = useParams(),
    [sp] = useSearchParams(),
    guestToken = sp.get("to") || undefined;
  const [ticket, store] = useState({ key: "", code: "" });
  const key = slug + ":" + guestToken;
  return (
    <>
      <InvitationFrame
        key={key}
        src={"/api/render/inv/" + slug}
        title="Undangan"
        live={{ slug, guestToken, onTicket: (code) => store({ key, code }) }}
        className="fixed inset-0 h-full w-full border-0 bg-white"
        testId="public-invitation-frame"
      />
      {ticket.key === key && ticket.code && <Pass code={ticket.code} />}
    </>
  );
}
