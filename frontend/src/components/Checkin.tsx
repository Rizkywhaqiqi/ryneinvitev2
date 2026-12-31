import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";

export default function Checkin({
  id,
  reload,
}: {
  id: string;
  reload: () => Promise<void>;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [scanning, scan] = useState(false),
    [msg, note] = useState(""),
    [busy, lock] = useState(false);
  const [code, set] = useState("");
  useEffect(() => {
    if (!scanning) return;
    let stop = false,
      stream: MediaStream | undefined,
      timer = 0;
    const close = () => {
      stop = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error();
        const { default: read } = await import("jsqr");
        if (stop) return;
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        const v = video.current;
        if (stop || !v) return close();
        v.srcObject = stream;
        await v.play();
        const canvas = document.createElement("canvas"),
          ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        const tick = () => {
          if (stop) return;
          if (v.videoWidth && v.videoHeight) {
            const ratio = Math.min(
              1,
              640 / Math.max(v.videoWidth, v.videoHeight),
            );
            canvas.width = v.videoWidth * ratio;
            canvas.height = v.videoHeight * ratio;
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
            const result = read(
              ctx.getImageData(0, 0, canvas.width, canvas.height).data,
              canvas.width,
              canvas.height,
            );
            if (result && /^RI:[a-f0-9]{32}$/.test(result.data)) {
              set(result.data.slice(3));
              scan(false);
              note("Kode terbaca. Konfirmasi untuk mencatat kehadiran.");
              return;
            }
          }
          timer = window.setTimeout(tick, 220);
        };
        tick();
      } catch {
        if (!stop) {
          scan(false);
          note(
            "Kamera tidak tersedia. Izinkan akses kamera atau masukkan kode tiket.",
          );
        }
      }
    };
    start();
    return close;
  }, [scanning]);
  return (
    <div className="glass p-5 mt-5 grid gap-3">
      <div className="flex flex-wrap justify-between items-center gap-2">
        <h2 className="font-semibold">Check-in tamu</h2>
        <button
          className="btn-ghost"
          disabled={busy}
          onClick={() => {
            set("");
            note("");
            scan(!scanning);
          }}
        >
          {scanning ? "Matikan kamera" : "Pindai QR"}
        </button>
      </div>
      {scanning && (
        <video
          ref={video}
          className="mx-auto max-h-72 rounded-xl"
          muted
          playsInline
        />
      )}
      <form
        className="flex flex-wrap gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          lock(true);
          note("");
          scan(false);
          try {
            const r = await api("/api/invitations/" + id + "/checkin", {
              body: { pass: code },
            });
            note(
              r.name +
                " berhasil check-in · undangan untuk " +
                r.pax +
                " orang.",
            );
            set("");
            await reload();
          } catch (e: any) {
            note(e.message);
          } finally {
            lock(false);
          }
        }}
      >
        <input
          aria-label="Kode tiket"
          placeholder="Kode tiket 32 karakter"
          className="field flex-1 min-w-[150px]"
          value={code}
          onChange={(e) =>
            set(e.target.value.trim().replace(/^RI:/i, "").toLowerCase())
          }
        />
        <button
          disabled={busy || !/^[a-f0-9]{32}$/.test(code)}
          className="btn-primary"
        >
          Konfirmasi check-in
        </button>
      </form>
      <p role="status" className="text-sm text-ember">
        {msg}
      </p>
    </div>
  );
}
