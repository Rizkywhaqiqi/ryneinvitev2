import { useState, useRef, useEffect } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import InvitationFrame from "../components/InvitationFrame";
function Pass({
  code,
  name,
  pax,
}: {
  code: string;
  name: string;
  pax: number;
}) {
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
        className="btn-primary fixed right-4 bottom-[max(5rem,env(safe-area-inset-bottom))] shadow-md"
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
        <p className="mt-3 font-semibold">{name}</p>
        <p>{pax} orang</p>
        {img && (
          <>
            <img
              className="mx-auto w-full max-w-xs"
              alt="Kode QR check-in"
              src={img}
            />
            <a className="underline" download="tiket-ryne.gif" href={img}>
              Simpan QR
            </a>
            {document.fullscreenEnabled && (
              <button
                className="chip"
                onClick={() =>
                  dialog.current
                    ?.querySelector("img")
                    ?.requestFullscreen()
                    .catch(() => {})
                }
              >
                Perbesar
              </button>
            )}
          </>
        )}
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
  const [ticket, store] = useState({ key: "", code: "", name: "", pax: 1 });
  const key = slug + ":" + guestToken;
  return (
    <>
      <InvitationFrame
        key={key}
        src={"/api/render/inv/" + slug}
        title="Undangan"
        live={{
          slug,
          guestToken,
          onTicket: (code, guest) => store({ key, code, ...guest }),
        }}
        className="fixed inset-0 h-full w-full border-0 bg-white"
        testId="public-invitation-frame"
      />
      {ticket.key === key && ticket.code && <Pass {...ticket} />}
    </>
  );
}
