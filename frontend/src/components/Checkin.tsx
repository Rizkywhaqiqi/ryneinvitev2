import { useEffect, useRef, useState } from "react";
import {
  Camera,
  ImagePlus,
  Search,
  Keyboard,
  ScanLine,
  Maximize2,
  Minimize2,
  CircleCheck,
} from "lucide-react";
import { api } from "../lib/api";

type Guest = {
  id?: string;
  name: string;
  pax: number;
  group_name?: string;
  checked_at?: string;
  full?: boolean;
};
type Ticket = { pass: string } | { guest_id: string };
const valid = /^[0-9a-f]{32}$/;
function readFrame(
  read: typeof import("jsqr").default,
  source: CanvasImageSource,
  w: number,
  h: number,
  max: number,
) {
  const scale = Math.min(1, max / Math.max(w, h)),
    c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(h * scale));
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, c.width, c.height);
  return read(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height)
    ?.data;
}
function cameraError(e: any) {
  switch (e.name) {
    case "NotAllowedError":
      return "Kamera diblokir. Buka izin situs di browser, izinkan kamera lalu coba lagi.";
    case "NotFoundError":
      return "Kamera tidak ditemukan. Pilih foto tiket atau cari nama tamu.";
    case "NotReadableError":
      return "Kamera sedang digunakan. Tutup aplikasi kamera lain lalu coba lagi.";
    default:
      return "Kamera tidak dapat dibuka. Buka halaman di Chrome atau Safari, atau gunakan foto tiket.";
  }
}
export default function Checkin({
  id,
  reload,
  title,
}: {
  id: string;
  reload: () => Promise<void>;
  title?: string;
}) {
  const video = useRef<HTMLVideoElement>(null),
    photo = useRef<HTMLInputElement>(null),
    panel = useRef<HTMLElement>(null);
  const [ready, showCamera] = useState(false);
  const [camera, start] = useState(false),
    [mode, tab] = useState("scan"),
    [focus, expand] = useState(false);
  const [text, set] = useState(""),
    [notice, note] = useState(""),
    [busy, lock] = useState(false);
  const [list, results] = useState<Guest[]>([]),
    [ticket, choose] = useState<{ guest: Guest; body: Ticket } | null>(null),
    [done, success] = useState("");
  const endpoint = "/api/invitations/" + id + "/checkin";
  function reset(next = "scan") {
    start(false);
    tab(next);
    note("");
    success("");
    set("");
    results([]);
    choose(null);
  }
  async function inspect(body: Ticket | { query: string }) {
    start(false);
    lock(true);
    note("");
    results([]);
    try {
      const r = await api(endpoint + "-preview", { body });
      if ("query" in body) {
        results(r.items);
        if (!r.items.length)
          note("Nama tidak ditemukan. Periksa ejaan atau pilih acara lain.");
      } else choose({ guest: r, body });
    } catch (e: any) {
      note(
        e.status
          ? e.message
          : "Tidak dapat memeriksa tiket. Periksa koneksi dan coba lagi.",
      );
    } finally {
      lock(false);
    }
  }
  function decoded(raw?: string) {
    if (!raw || !/^RI:[a-f0-9]{32}$/.test(raw)) {
      start(false);
      note(
        "QR tiket RyneInvite tidak terbaca. Pastikan seluruh kotak QR terlihat.",
      );
      return;
    }
    void inspect({ pass: raw.slice(3) });
  }
  useEffect(() => {
    if (!camera) {
      showCamera(false);
      return;
    }
    let stopped = false,
      stream: MediaStream | undefined,
      timer = 0;
    const close = () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    const hide = () => {
      if (document.hidden) start(false);
    };
    document.addEventListener("visibilitychange", hide);
    async function run() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Error();
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        const v = video.current;
        if (!v || stopped) return close();
        v.srcObject = stream;
        await v.play();
        if (stopped) return;
        showCamera(true);
        const { default: read } = await import("jsqr");
        const tick = () => {
          if (stopped) return;
          try {
            if (v.readyState >= 2 && v.videoWidth) {
              const raw = readFrame(read, v, v.videoWidth, v.videoHeight, 800);
              if (raw) {
                close();
                decoded(raw);
                return;
              }
            }
            timer = window.setTimeout(tick, 240);
          } catch {
            close();
            start(false);
            note("Pemindaian terhenti. Coba kembali atau pilih foto.");
          }
        };
        tick();
      } catch (e) {
        if (!stopped) {
          start(false);
          note(cameraError(e));
        }
      }
    }
    void run();
    return () => {
      close();
      document.removeEventListener("visibilitychange", hide);
    };
  }, [camera, id]);
  useEffect(() => {
    if (!focus) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        start(false);
        expand(false);
      }
    };
    window.addEventListener("keydown", esc);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", esc);
    };
  }, [focus]);
  async function upload(file: File) {
    start(false);
    lock(true);
    note("");
    const url = URL.createObjectURL(file);
    let raw;
    try {
      if (file.size > 12 * 1024 * 1024) throw Error();
      const img = new Image();
      img.src = url;
      await img.decode();
      const { default: read } = await import("jsqr");
      raw = readFrame(read, img, img.naturalWidth, img.naturalHeight, 1600);
    } catch {
      note("Pilih foto PNG, JPG, WebP atau GIF hingga 12 MB.");
      return;
    } finally {
      URL.revokeObjectURL(url);
      lock(false);
    }
    decoded(raw);
  }
  async function confirm() {
    if (!ticket || busy) return;
    const { guest, body } = ticket;
    lock(true);
    note("");
    try {
      const r = await api(endpoint, {
        body: { ...body, name: guest.name, pax: guest.pax },
      });
      choose(null);
      success(r.name + " · " + r.pax + " orang");
      try {
        navigator.vibrate?.(90);
        const ctx = new AudioContext(),
          o = ctx.createOscillator(),
          gain = ctx.createGain();
        gain.gain.value = 0.045;
        o.frequency.value = 760;
        o.connect(gain).connect(ctx.destination);
        o.onended = () => void ctx.close();
        o.start();
        o.stop(ctx.currentTime + 0.12);
      } catch {}
      void reload();
    } catch (e: any) {
      reset();
      note(
        e.status
          ? e.message
          : "Koneksi terputus. Periksa tiket kembali untuk memastikan statusnya.",
      );
      void reload();
    } finally {
      lock(false);
    }
  }
  const guest = ticket?.guest;
  return (
    <section
      id="scanner"
      ref={panel}
      style={{ scrollMarginTop: "6rem", overflowWrap: "anywhere" }}
      className={
        focus
          ? "fixed inset-0 z-[1000] bg-[#faf8f4] overflow-auto px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
          : "glass mt-5 p-4 md:p-7"
      }
    >
      <div className="mx-auto max-w-xl grid gap-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-stone break-words">
              {title}
            </p>
            <h2 className="font-display text-3xl">Check-in tamu</h2>
          </div>
          <button
            className="btn-ghost"
            aria-pressed={focus}
            onClick={() => {
              if (focus) start(false);
              expand(!focus);
            }}
          >
            {focus ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
            {focus ? "Tutup" : "Fokus"}
          </button>
        </div>
        {busy && <p role="status">Memproses…</p>}
        {notice && (
          <p
            role="alert"
            className="p-4 rounded-xl text-sm text-amber-950 bg-amber-50"
          >
            {notice}
          </p>
        )}
        {done ? (
          <div
            role="status"
            className="rounded-2xl bg-emerald-50 text-emerald-950 p-6 text-center grid gap-3"
          >
            <CircleCheck className="mx-auto" size={40} />
            <strong>Berhasil check-in</strong>
            <p>{done}</p>
            <button
              className="btn-primary"
              onClick={() => {
                reset();
                start(true);
              }}
            >
              Pindai tiket berikutnya
            </button>
            <button className="py-2 underline" onClick={() => reset()}>
              Pilih cara lain
            </button>
          </div>
        ) : guest ? (
          <div
            className={
              "grid gap-4 rounded-2xl p-5 border " +
              (guest.checked_at || guest.full
                ? "bg-amber-50 border-amber-300 text-amber-950"
                : "bg-white border-emerald-200")
            }
          >
            <p className="font-semibold text-sm">
              {guest.checked_at
                ? "Sudah check-in · " +
                  new Date(guest.checked_at).toLocaleString("id-ID")
                : guest.full
                  ? "Kuota check-in habis"
                  : "Cocokkan dengan tamu di depan Anda"}
            </p>
            <h3 className="font-display text-4xl break-words">{guest.name}</h3>
            <p>
              Undangan untuk {guest.pax} orang{" "}
              {guest.group_name && " · " + guest.group_name}
            </p>
            {!guest.checked_at && !guest.full && (
              <button className="btn-primary" disabled={busy} onClick={confirm}>
                Konfirmasi check-in
              </button>
            )}
            <button
              disabled={busy}
              className="btn-ghost"
              onClick={() => reset()}
            >
              Kembali ke pemindai
            </button>
          </div>
        ) : (
          <fieldset className="min-w-0 grid gap-3" disabled={busy}>
            {mode === "scan" ? (
              <>
                <div className="relative rounded-3xl overflow-hidden bg-[#172c29] text-white text-center">
                  {camera ? (
                    <div className="relative mb-3 overflow-hidden">
                      <video
                        muted
                        playsInline
                        ref={video}
                        className="w-full h-[min(45dvh,360px)] object-contain"
                      />
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 grid place-items-center pointer-events-none"
                      >
                        {ready && (
                          <div className="w-[min(50vw,29dvh)] aspect-square rounded-2xl border-2 border-emerald-200 shadow-[0_0_0_999px_rgba(0,0,0,0.28)]" />
                        )}
                      </div>
                      <p
                        role="status"
                        className="absolute inset-x-0 bottom-1 text-xs text-white"
                      >
                        <span className="rounded-full bg-black/70 px-3 py-1">
                          {ready
                            ? "Posisikan QR di tengah"
                            : "Izinkan kamera di browser…"}
                        </span>
                      </p>
                    </div>
                  ) : (
                    <div className="p-7 grid justify-items-center gap-3">
                      <ScanLine
                        size={60}
                        strokeWidth={1.2}
                        className="text-emerald-200"
                      />
                      <p className="text-sm">
                        Arahkan kamera ke satu tiket QR.
                      </p>
                    </div>
                  )}
                  <button
                    className="mb-5 inline-flex gap-2 items-center rounded-full py-3 px-6 bg-white text-black font-semibold"
                    onClick={() => {
                      note("");
                      start(!camera);
                    }}
                  >
                    <Camera size={18} />
                    {camera ? "Matikan kamera" : "Aktifkan kamera"}
                  </button>
                </div>
                <input
                  ref={photo}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void upload(f);
                  }}
                />
                <button
                  className="btn-ghost"
                  onClick={() => {
                    start(false);
                    photo.current?.click();
                  }}
                >
                  <ImagePlus size={18} />
                  Pindai dari foto
                </button>
                <button className="btn-ghost" onClick={() => reset("name")}>
                  <Search size={18} />
                  Cari nama tamu
                </button>
                <button
                  className="py-3 text-sm flex items-center justify-center gap-2"
                  onClick={() => reset("code")}
                >
                  <Keyboard size={16} />
                  Masukkan kode tiket
                </button>
              </>
            ) : (
              <>
                <form
                  className="grid gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (mode === "name") void inspect({ query: text.trim() });
                    else void inspect({ pass: text });
                  }}
                >
                  <label className="text-sm">
                    {mode === "name"
                      ? "Ketik minimal dua huruf nama tamu"
                      : "Tempel kode yang tertera di bawah QR"}
                    <input
                      className="field mt-2"
                      autoFocus
                      autoComplete="off"
                      maxLength={80}
                      value={text}
                      onChange={(e) => {
                        results([]);
                        note("");
                        set(
                          mode === "code"
                            ? e.target.value
                                .trim()
                                .replace(/^RI:/i, "")
                                .toLowerCase()
                            : e.target.value,
                        );
                      }}
                    />
                  </label>
                  <button
                    disabled={
                      mode === "name"
                        ? text.trim().length < 2
                        : !valid.test(text)
                    }
                    className="btn-primary"
                  >
                    {mode === "name" ? "Cari tamu" : "Periksa tiket"}
                  </button>
                </form>
                {list.map((g) => (
                  <button
                    key={g.id}
                    className="text-left rounded-xl border bg-white p-4 hover:border-emerald-600 focus-visible:ring-2"
                    onClick={() => inspect({ guest_id: g.id! })}
                  >
                    <b>{g.name}</b> · {g.pax} orang{" "}
                    <small>
                      {g.group_name} {g.checked_at ? "Sudah masuk" : "Pilih"}
                    </small>
                  </button>
                ))}
                {list.length === 20 && (
                  <small>
                    Menampilkan 20 hasil. Ketik nama lebih lengkap untuk
                    mempersempit pencarian.
                  </small>
                )}
                <button className="btn-ghost" onClick={() => reset()}>
                  Kembali ke pemindai
                </button>
              </>
            )}
          </fieldset>
        )}
      </div>
    </section>
  );
}
