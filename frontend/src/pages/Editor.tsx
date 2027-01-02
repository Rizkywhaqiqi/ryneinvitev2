import { MusicPicker, type MusicValue } from "../components/MusicLibrary";
import { FilePick } from "../components/FilePick";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import InvitationFrame from "../components/InvitationFrame";
import { api, apiUrl, PACKAGE_RANK } from "../lib/api";
import { useApp } from "../lib/app";
import { optimizeImage } from "../lib/optimizeImage";

type F = [string, string, string?];
const LISTS: Record<string, { label: string; fields: F[]; blank: any }> = {
  hosts: {
    label: "Pemilik acara",
    fields: [
      ["name", "Nama panggilan"],
      ["full_name", "Nama lengkap"],
      ["parents", "Keluarga / orang tua"],
      ["age", "Usia (opsional)"],
      ["photo", "Foto", "image"],
    ],
    blank: { name: "", full_name: "" },
  },
  events: {
    label: "Jadwal acara",
    fields: [
      ["name", "Nama acara"],
      ["date", "Tanggal", "date"],
      ["start", "Mulai", "time"],
      ["end", "Selesai", "time"],
      ["timezone", "Zona waktu"],
      ["venue.name", "Tempat"],
      ["venue.address", "Alamat"],
      ["venue.map_url", "Tautan Google Maps"],
    ],
    blank: {
      name: "",
      date: "",
      start: "",
      end: "",
      timezone: "WIB",
      venue: {},
    },
  },
  rundown: {
    label: "Rundown acara",
    fields: [
      ["time", "Jam", "time"],
      ["end", "Selesai", "time"],
      ["event", "Kelompok acara"],
      ["title", "Kegiatan"],
      ["description", "Keterangan", "textarea"],
    ],
    blank: { time: "", title: "" },
  },
  story: {
    label: "Kisah",
    fields: [
      ["year", "Tahun"],
      ["title", "Judul"],
      ["text", "Cerita", "textarea"],
    ],
    blank: { year: "", title: "", text: "" },
  },
  gallery: {
    label: "Galeri",
    fields: [
      ["src", "Foto", "image"],
      ["caption", "Keterangan"],
    ],
    blank: { src: "" },
  },
  "gift.accounts": {
    label: "Rekening tanda kasih",
    fields: [
      ["bank", "Bank / e-wallet"],
      ["number", "Nomor"],
      ["holder", "Atas nama"],
    ],
    blank: { bank: "", number: "", holder: "" },
  },
};
const SECTIONS = [
  ["rundown", "Rundown acara"],
  ["music", "Musik"],
  ["gallery", "Galeri"],
  ["story", "Kisah"],
  ["dresscode", "Dress code"],
  ["gift", "Tanda kasih"],
  ["rsvp", "RSVP"],
  ["wishes", "Ucapan"],
];
const get = (o: any, p: string) =>
  p.split(".").reduce((a, k) => (a == null ? a : a[k]), o);
const setPath = (o: any, p: string, v: any) => {
  const c = structuredClone(o || {});
  const ks = p.split(".");
  let t = c;
  ks.slice(0, -1).forEach((k) => {
    t[k] = t[k] && typeof t[k] === "object" ? t[k] : {};
    t = t[k];
  });
  t[ks[ks.length - 1]] = v;
  return c;
};

export default function Editor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { catalog } = useApp();
  const [d, setD] = useState<any>(null);
  const [data, setData] = useState<any>(null);
  const [title, setTitle] = useState("");
  const [mobile, show] = useState(false),
    [view, resize] = useState("phone"),
    [republish, mark] = useState(false);
  const [status, setStatus] = useState("Tersimpan");
  const [msg, setMsg] = useState("");
  const [frameKey, setFrameKey] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  const queue = useRef<Promise<boolean>>(Promise.resolve(true));
  const latest = useRef({ data, title });
  latest.current = { data, title };
  const [busy, setBusy] = useState(false);
  const [mediaBusy, setMediaBusy] = useState(false);
  const mediaLock = useRef(false);
  const [loadError, setLoadError] = useState("");
  const load = () =>
    api(`/api/invitations/${id}`).then((r) => {
      setD(r);
      setData(r.invitation.data_json);
      setTitle(r.invitation.title);
      if (location.hash === "#tiket-qr")
        requestAnimationFrame(() =>
          document
            .getElementById("tiket-qr")
            ?.scrollIntoView({ block: "center" }),
        );
      setLoadError("");
    });
  useEffect(() => {
    load().catch((e) => setLoadError(e.message));
    const refresh = window.setInterval(
      () => {
        api(`/api/invitations/${id}`)
          .then((r) =>
            setD((prev: any) =>
              prev ? { ...prev, preview_token: r.preview_token } : prev,
            ),
          )
          .catch(() => {});
      },
      20 * 60 * 1000,
    );
    return () => {
      window.clearTimeout(timer.current);
      window.clearInterval(refresh);
    };
  }, [id]);
  const save = (
    payload = latest.current.data,
    currentTitle = latest.current.title,
  ): Promise<boolean> => {
    window.clearTimeout(timer.current);
    setStatus("Menyimpan…");
    const task = queue.current
      .catch(() => false)
      .then(async () => {
        try {
          const response = await api(`/api/invitations/${id}`, {
            method: "PUT",
            body: { title: currentTitle, data: payload },
          });
          mark(!!response.needs_republish);
          if (
            latest.current.data === payload &&
            latest.current.title === currentTitle
          )
            setStatus("Tersimpan");
          return true;
        } catch (e: any) {
          setStatus("Gagal menyimpan");
          setMsg(e.message);
          return false;
        }
      });
    queue.current = task;
    return task;
  };
  const change = (next: any) => {
    latest.current.data = next;
    setData(next);
    setStatus("Belum disimpan");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => save(), 1500);
  };
  const act = async (path: string, ok: string) => {
    if (busy) return;
    setBusy(true);
    setMsg("");
    try {
      if (!(await save())) return;
      await api(`/api/invitations/${id}/${path}`, { method: "POST" });
      mark(false);
      setMsg(ok);
      await load();
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (status === "Tersimpan") return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [status]);
  const upload = async (file: File) => {
    if (d?.invitation?.entitlement_status !== "active")
      throw new Error("Unggah foto tersedia setelah pembayaran terverifikasi.");
    if (mediaLock.current)
      throw new Error("Tunggu unggahan sebelumnya selesai.");
    mediaLock.current = true;
    setMediaBusy(true);
    try {
      const blob = await optimizeImage(file, async (pixels, quality) => {
        const { default: encode } = await import("@jsquash/webp/encode.js");
        return encode(pixels, { quality: Math.round(quality * 100) });
      });
      const r = await api(`/api/invitations/${id}/media`, {
        raw: blob,
        contentType: "image/webp",
      });
      setD((d: any) => ({ ...d, media: [...d.media, r] }));
      return { url: r.url as string, bytes: blob.size };
    } finally {
      mediaLock.current = false;
      setMediaBusy(false);
    }
  };
  const preview = useMemo(() => {
    if (!data || !d) return null;
    const signed = (v: any): any =>
      typeof v === "string" && v.startsWith("/api/pub/media/")
        ? v + "?pt=" + encodeURIComponent(d.preview_token)
        : Array.isArray(v)
          ? v.map(signed)
          : v && typeof v === "object"
            ? Object.fromEntries(
                Object.entries(v).map(([k, item]) => [k, signed(item)]),
              )
            : v;
    const visibleData = { ...data };
    if (!d.theme.background_photo) delete visibleData.background;
    return signed({
      ...visibleData,
      labels: d.labels,
      invitation: {
        id,
        slug: d.invitation.slug,
        title,
        category: d.invitation.category_code,
      },
      contract: "ryne.data@1",
    });
  }, [data, d, title, id]);
  if (loadError)
    return (
      <div className="p-12 text-center">
        <p>{loadError}</p>
        <Link to="/dashboard" className="underline">
          Kembali ke dasbor
        </Link>
      </div>
    );
  if (!d || !data)
    return <p className="p-24 text-center text-stone">Memuat editor…</p>;
  const inv = d.invitation;
  const rank = inv.package_rank ?? PACKAGE_RANK[inv.package_code];
  const fields: string[] = d.fields || [];
  const media: any[] = d.media || [];
  const bytes = media.reduce((n, m) => n + m.bytes, 0);
  const textField = (p: string, label: string, area = false) => {
    const props = {
      className: "field",
      value: get(data, p) || "",
      onChange: (
        e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
      ) => change(setPath(latest.current.data, p, e.target.value)),
      "data-testid": "field-" + p,
    };
    return (
      <label>
        <span className="label">{label}</span>
        {area ? <textarea rows={3} {...props} /> : <input {...props} />}
      </label>
    );
  };
  const expired = inv.active_until && inv.active_until <= Date.now();
  const go = (e: React.MouseEvent) => {
    e.preventDefault();
    if (!mediaBusy && !busy) {
      if (status === "Tersimpan") navigate("/dashboard");
      else
        void save().then((ok) => {
          if (ok) navigate("/dashboard");
        });
    }
  };
  const blocks = [
    "Template",
    "Identitas",
    ...Object.keys(LISTS)
      .filter((k) => fields.includes(k.split(".")[0]) || k === "hosts")
      .map((k) => d.labels?.[k] || LISTS[k].label),
    ...(d.theme.background_photo ? ["Latar belakang undangan"] : []),
    ...(fields.includes("gift") ? ["Kirim hadiah"] : []),
    "Dress code",
    ...(inv.qr_enabled ? ["Tiket QR & check-in"] : []),
    "RSVP & musik",
    "Bagian opsional",
    "Media",
  ];
  return (
    <div className={"editor-shell " + (mobile ? "previewing" : "")}>
      <header className="editbar">
        <Link to="/dashboard" onClick={go} className="flex gap-2 items-center">
          <ArrowLeft size={17} />
          Dasbor
        </Link>
        <span className="flex-1 text-sm truncate">{title}</span>
        <button
          type="button"
          className="btn bg-mist text-ember lg:hidden"
          onClick={() => show(!mobile)}
        >
          {mobile ? "Edit data" : "Pratinjau"}
        </button>
        <span className="hidden lg:block text-sm" role="status">
          {status}
        </span>
      </header>
      <nav className="edit-menu" aria-label="Bagian undangan">
        {blocks.map((b, i) => (
          <button
            key={i}
            onClick={() => {
              const target = document.querySelectorAll<HTMLDetailsElement>(
                ".editor-form details.editor-section",
              )[i];
              if (target) {
                target.open = true;
                target.scrollIntoView({ block: "start" });
              }
            }}
          >
            {b}
          </button>
        ))}
      </nav>
      <div className="editor-form">
        <fieldset disabled={mediaBusy || busy} className="min-w-0">
          <input
            aria-label="Judul undangan"
            maxLength={100}
            className="w-full font-semibold text-xl bg-white text-ember border-b border-mist pb-2"
            value={title}
            onChange={(e) => {
              latest.current.title = e.target.value;
              setTitle(e.target.value);
              change(latest.current.data);
            }}
            data-testid="editor-title"
          />
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span
              className="rounded-full bg-mist px-3 py-1"
              data-testid="editor-save-status"
            >
              {status}
            </span>
            <span className="rounded-full bg-mist px-3 py-1 capitalize">
              Paket {inv.package_code}
            </span>
            <span
              className="rounded-full bg-mist px-3 py-1"
              data-testid="editor-pub-status"
            >
              {inv.status === "published"
                ? "Terbit"
                : inv.status === "draft"
                  ? "Draf"
                  : "Tidak terbit"}
            </span>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              className="btn-primary py-2.5"
              disabled={busy}
              onClick={() => save()}
              data-testid="editor-save"
            >
              Simpan
            </button>
            <button
              className="btn-ember py-2.5"
              disabled={
                !!expired ||
                busy ||
                mediaBusy ||
                inv.entitlement_status !== "active"
              }
              onClick={() => act("publish", "Undangan diterbitkan.")}
              data-testid="editor-publish"
            >
              {inv.status === "published" ? "Perbarui terbitan" : "Terbitkan"}
            </button>
            {inv.status === "published" && (
              <>
                <button
                  className="btn-ghost py-2.5"
                  disabled={busy}
                  onClick={() => act("unpublish", "Publikasi disembunyikan.")}
                  data-testid="editor-unpublish"
                >
                  Sembunyikan
                </button>
                <a
                  className="btn-ghost py-2.5"
                  href={`/u/${inv.slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="editor-open-live"
                >
                  Buka
                </a>
              </>
            )}
          </div>
          {inv.entitlement_status !== "active" && (
            <p
              className="mt-3 rounded-2xl bg-ember/10 p-3 text-sm text-ember"
              data-testid="editor-pending-note"
            >
              Draf teks dapat disusun. Unggah media, tambah tamu, dan publikasi
              tersedia setelah pembayaran terverifikasi.
            </p>
          )}
          {msg && (
            <p
              className="mt-3 rounded-2xl bg-white/70 p-3 text-sm"
              data-testid="editor-message"
            >
              {msg}
            </p>
          )}

          {expired ? (
            <p role="alert">Masa aktif berakhir.</p>
          ) : (
            republish &&
            inv.status === "published" && (
              <p className="mt-3 text-sm text-ember" role="status">
                Perubahan draf belum tampil di tautan tamu. Pilih Perbarui
                terbitan.
              </p>
            )
          )}
          <Block title="Template">
            <select
              className="field"
              value={d.theme.slug}
              disabled={busy}
              onChange={async (e) => {
                const slug = e.target.value;
                setBusy(true);
                try {
                  if (!(await save())) return;
                  await api(`/api/invitations/${id}/theme`, {
                    method: "PUT",
                    body: { theme_slug: slug },
                  });
                  await load();
                  mark(inv.status === "published");
                  setFrameKey((k) => k + 1);
                } catch (x: any) {
                  setMsg(x.message);
                } finally {
                  setBusy(false);
                }
              }}
              data-testid="editor-theme-select"
            >
              {catalog.map((c) => (
                <option
                  key={c.slug}
                  value={c.slug}
                  disabled={c.collection_rank > rank}
                >
                  {c.name}
                  {c.collection_rank > rank
                    ? ` (butuh ${c.collection_name})`
                    : ""}
                </option>
              ))}
            </select>
          </Block>
          <Block title="Identitas">
            {textField("headline", "Nama di sampul")}
            {textField("quote.text", "Kutipan", true)}
            {textField("quote.source", "Sumber kutipan")}
            <ImageField
              label="Foto sampul"
              value={get(data, "cover.photo")}
              onUpload={upload}
              onChange={(v) =>
                change(setPath(latest.current.data, "cover.photo", v))
              }
              testId="cover"
            />
          </Block>
          {Object.entries(LISTS)
            .filter(([k]) => fields.includes(k.split(".")[0]) || k === "hosts")
            .map(([k, cfg]) => (
              <Block key={k} title={d.labels?.[k] || cfg.label}>
                <ListEditor
                  items={get(data, k) || []}
                  cfg={cfg}
                  upload={upload}
                  onChange={(v) => change(setPath(latest.current.data, k, v))}
                  testId={k}
                />
              </Block>
            ))}
          {d.theme.background_photo && (
            <Block title="Latar belakang undangan">
              <p className="text-sm text-stone">
                Pilih latar bawaan atau gunakan foto sendiri. Efek dan posisi
                foto mengikuti desain template; foto sampul dan galeri tetap
                terpisah.
              </p>
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-mist/60 p-3"
                data-testid="background-mode"
              >
                <span className="text-sm font-medium">
                  Aktif:{" "}
                  {get(data, "background.photo")
                    ? "Foto sendiri"
                    : "Latar bawaan"}
                </span>
                {get(data, "background.photo") && (
                  <button
                    type="button"
                    className="btn-ghost py-2 text-sm"
                    onClick={() =>
                      change(
                        setPath(latest.current.data, "background.photo", ""),
                      )
                    }
                  >
                    Kembali ke bawaan
                  </button>
                )}
              </div>
              <ImageField
                label="Foto latar (opsional)"
                value={get(data, "background.photo")}
                onUpload={upload}
                onChange={(v) =>
                  change(setPath(latest.current.data, "background.photo", v))
                }
                testId="background"
              />
              {get(data, "cover.photo") && (
                <button
                  type="button"
                  className="btn-ghost justify-self-start text-sm"
                  onClick={() =>
                    change(
                      setPath(
                        latest.current.data,
                        "background.photo",
                        get(latest.current.data, "cover.photo"),
                      ),
                    )
                  }
                >
                  Gunakan foto sampul
                </button>
              )}
              <p className="text-xs text-stone">
                Foto baru menggunakan kuota media paket. Menggunakan foto sampul
                tidak menambah unggahan.
              </p>
            </Block>
          )}
          {fields.includes("gift") && (
            <Block title="Kirim hadiah">
              {textField("gift.address", "Alamat penerima (opsional)", true)}
              <p className="text-xs text-stone">
                Alamat dapat terlihat oleh tamu setelah diterbitkan. Isi hanya
                jika ingin membagikannya.
              </p>
            </Block>
          )}
          <Block title="Dress code">
            {textField("dresscode.text", "Keterangan")}
            <label className="block">
              <span className="label">
                Warna (pisahkan dengan koma, format #hex)
              </span>
              <input
                className="field"
                defaultValue={(get(data, "dresscode.colors") || []).join(", ")}
                onBlur={(e) =>
                  change(
                    setPath(
                      data,
                      "dresscode.colors",
                      e.target.value
                        .split(",")
                        .map((x) => x.trim())
                        .filter((x) => /^#[0-9a-f]{3,8}$/i.test(x)),
                    ),
                  )
                }
                data-testid="field-dresscode.colors"
              />
            </label>
          </Block>
          {!!inv.qr_enabled && (
            <Block title="Tiket QR & check-in">
              <div id="tiket-qr" className="scroll-mt-24">
                <label className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={!!data.guestpass?.enabled}
                    onChange={(e) =>
                      change(
                        setPath(data, "guestpass.enabled", e.target.checked),
                      )
                    }
                  />
                  Aktifkan tiket QR untuk setiap tautan pribadi
                  {inv.qr_limit != null
                    ? " · " + inv.qr_limit + " check-in"
                    : ""}
                </label>
                <p className="text-sm mt-2">
                  Simpan dan terbitkan perubahan. Lalu tambahkan tamu dan
                  bagikan tautan pribadi. Tautan umum tidak menampilkan QR.
                </p>
                <button
                  type="button"
                  className="underline text-sm"
                  onClick={async () => {
                    if (await save()) navigate("/tamu/" + id + "?tab=qr");
                  }}
                >
                  Simpan draf dan kelola tiket
                </button>
              </div>
            </Block>
          )}
          <Block title="RSVP & musik">
            <label className="flex items-center gap-3">
              <input
                type="checkbox"
                checked={
                  data.rsvp?.enabled !== false && data.sections?.rsvp !== false
                }
                onChange={(e) =>
                  change(
                    setPath(
                      setPath(data, "sections.rsvp", e.target.checked),
                      "rsvp.enabled",
                      e.target.checked,
                    ),
                  )
                }
                data-testid="field-rsvp.enabled"
              />
              Aktifkan RSVP
            </label>
            <label className="flex items-center gap-3">
              <input
                type="checkbox"
                checked={
                  data.wishes?.enabled !== false &&
                  data.sections?.wishes !== false
                }
                onChange={(e) =>
                  change(
                    setPath(
                      setPath(data, "sections.wishes", e.target.checked),
                      "wishes.enabled",
                      e.target.checked,
                    ),
                  )
                }
                data-testid="field-wishes.enabled"
              />
              Aktifkan ucapan tamu
            </label>
            <label className="label">
              Batas orang per RSVP
              <select
                className="field"
                value={data.rsvp?.max_pax ?? 5}
                onChange={(e) =>
                  change(setPath(data, "rsvp.max_pax", Number(e.target.value)))
                }
              >
                {Array.from({ length: 20 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1} orang
                  </option>
                ))}
              </select>
            </label>
            <MusicPicker
              value={get(data, "music") || { src: "", title: "" }}
              privatePreview={preview?.music?.src}
              disabled={mediaBusy}
              onChange={async (v: MusicValue) => {
                const next = setPath(latest.current.data, "music", v);
                change(next);
                if (await save(next, latest.current.title))
                  setFrameKey((k) => k + 1);
              }}
            />
            {inv.music_upload ? (
              <label className="block">
                <span className="label">
                  Unggah musik sendiri (MP3, maks. 8 MB)
                </span>
                <FilePick
                  disabled={mediaBusy || inv.entitlement_status !== "active"}
                  accept=".mp3,audio/mpeg"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.currentTarget.value = "";
                    if (!f || mediaLock.current) return;
                    if (f.size > 8 * 1024 * 1024) {
                      setMsg("Musik maksimal 8 MB");
                      return;
                    }
                    mediaLock.current = true;
                    setMediaBusy(true);
                    try {
                      const r = await api(`/api/invitations/${id}/media`, {
                        raw: f,
                        contentType: "audio/mpeg",
                      });
                      setD((d: any) => ({ ...d, media: [...d.media, r] }));
                      const next = setPath(latest.current.data, "music", {
                        src: r.url,
                        title: f.name.replace(/\.mp3$/i, "").slice(0, 120),
                      });
                      change(next);
                      if (await save(next, latest.current.title))
                        setFrameKey((k) => k + 1);
                    } catch (x: any) {
                      setMsg(x.message);
                    } finally {
                      mediaLock.current = false;
                      setMediaBusy(false);
                    }
                  }}
                  data-testid="field-music-upload"
                />
              </label>
            ) : (
              <p className="text-sm text-stone">
                Koleksi musik tersedia untuk semua paket. Unggah musik pribadi
                memerlukan paket yang mendukung fitur tersebut.
              </p>
            )}
          </Block>
          <Block title="Bagian opsional">
            {SECTIONS.filter(
              ([k]) =>
                !["rsvp", "wishes"].includes(k) &&
                fields.includes(k) &&
                (k === "rundown" ||
                  !d.theme.optional_sections?.length ||
                  d.theme.optional_sections.includes(k)),
            ).map(([k, l]) => (
              <label key={k} className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={get(data, `sections.${k}`) !== false}
                  onChange={(e) =>
                    change(setPath(data, `sections.${k}`, e.target.checked))
                  }
                  data-testid={`section-toggle-${k}`}
                />
                {l}
              </label>
            ))}
          </Block>
          <Block title="Media">
            <p className="text-sm">
              Terpakai {(bytes / 1048576).toFixed(2)} dari{" "}
              {inv.storage_mb ?? 96} MB
            </p>
            <progress
              className="w-full"
              max={(inv.storage_mb ?? 96) * 1048576}
              value={bytes}
            />
            <p className="text-xs text-stone">
              Jumlah foto mengikuti sisa penyimpanan. Foto dan musik unggahan
              berbagi kuota. Memakai ulang berkas tidak menambah pemakaian.
            </p>
            {media.map((m) => {
              const url = "/api/pub/" + m.r2_key;
              return (
                <div key={m.id} className="flex gap-2 flex-wrap items-center">
                  <button
                    type="button"
                    className="chip"
                    disabled={status !== "Tersimpan" || mediaBusy || busy}
                    onClick={async () => {
                      if (
                        !confirm(
                          "Hapus permanen berkas yang tidak digunakan ini?",
                        )
                      )
                        return;
                      try {
                        await api("/api/invitations/" + id + "/manage", {
                          body: { action: "media", id: m.id },
                        });
                        setD((old: any) => ({
                          ...old,
                          media: old.media.filter((a: any) => a.id !== m.id),
                        }));
                      } catch (e: any) {
                        alert(e.message);
                      }
                    }}
                  >
                    Hapus
                  </button>
                  <small>
                    {m.created_at &&
                      new Date(m.created_at).toLocaleDateString("id-ID")}{" "}
                    · {Math.ceil(m.bytes / 1024)} KB
                  </small>
                  {m.kind === "image" ? (
                    <>
                      <img
                        loading="lazy"
                        className="rounded-lg w-14 h-14 object-cover"
                        alt="Foto unggahan"
                        src={apiUrl(url)}
                      />
                      <button
                        className="chip"
                        onClick={() =>
                          change(setPath(data, "cover.photo", url))
                        }
                      >
                        Sampul
                      </button>
                      {d.theme.background_photo && (
                        <button
                          className="chip"
                          onClick={() =>
                            change(setPath(data, "background.photo", url))
                          }
                        >
                          Latar
                        </button>
                      )}
                      {fields.includes("gallery") && (
                        <button
                          className="chip"
                          disabled={data.gallery?.some(
                            (g: any) => g.src === url,
                          )}
                          onClick={() =>
                            change(
                              setPath(data, "gallery", [
                                ...(data.gallery || []),
                                { src: url },
                              ]),
                            )
                          }
                        >
                          Galeri
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <audio
                        className="w-full"
                        preload="none"
                        controls
                        src={apiUrl(url)}
                      />
                      <button
                        className="chip"
                        onClick={() =>
                          change(
                            setPath(data, "music", {
                              src: url,
                              title: "Musik saya",
                            }),
                          )
                        }
                      >
                        Gunakan musik
                      </button>
                    </>
                  )}
                </div>
              );
            })}
          </Block>
        </fieldset>
        {mediaBusy && (
          <p role="status" className="mt-3 text-sm text-stone">
            Mengoptimalkan dan mengunggah foto…
          </p>
        )}
      </div>
      <div className="editor-stage">
        <div className="flex gap-2 justify-center mb-3 shrink-0">
          {["Ponsel", "Tablet", "Desktop"].map((name, i) => (
            <button
              key={name}
              onClick={() => resize(["phone", "tablet", "desktop"][i])}
              aria-pressed={view === ["phone", "tablet", "desktop"][i]}
              className={
                "chip " +
                (view === ["phone", "tablet", "desktop"][i] ? "chip-on" : "")
              }
            >
              {name}
            </button>
          ))}
        </div>
        <div
          className={
            view === "phone"
              ? "phone w-full max-w-[390px]"
              : view === "tablet"
                ? "w-full max-w-[768px] overflow-hidden"
                : "w-full max-w-[1280px] overflow-hidden"
          }
        >
          <InvitationFrame
            width={
              view === "tablet" ? 768 : view === "desktop" ? 1280 : undefined
            }
            key={frameKey}
            src={`/api/render/draft/${id}?pt=${d.preview_token}`}
            title="Pratinjau langsung"
            data={preview}
            className="w-full bg-white h-[min(76dvh,810px)]"
            testId="editor-preview"
          />
        </div>
      </div>
    </div>
  );
}

function Block({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <details open className="editor-section mt-6 border-t border-mist pt-5">
      <summary className="font-semibold text-ember">{title}</summary>
      <div className="mt-4 grid gap-4">{children}</div>
    </details>
  );
}

type PhotoResult = { url: string; bytes: number };

function ImageField({
  label,
  value,
  onUpload,
  onChange,
  testId,
}: {
  label: string;
  value?: string;
  onUpload: (f: File) => Promise<PhotoResult>;
  onChange: (v: string) => void;
  testId: string;
}) {
  const [result, setResult] = useState<PhotoResult>();
  const [working, setWorking] = useState(false);
  const [err, setErr] = useState("");
  return (
    <div>
      <span className="label">{label}</span>
      <div className="flex items-center gap-3">
        {value && (
          <img
            src={apiUrl(value)}
            alt=""
            className="h-16 w-16 rounded-xl object-cover"
          />
        )}
        <FilePick
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
          className="text-sm"
          data-testid={`upload-${testId}`}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            const input = e.currentTarget;
            if (!f) return;
            setWorking(true);
            setErr("");
            try {
              const uploaded = await onUpload(f);
              setResult(uploaded);
              onChange(uploaded.url);
            } catch (x: any) {
              setErr(x.message);
            } finally {
              input.value = "";
              setWorking(false);
            }
          }}
        />
        {value && (
          <button
            type="button"
            className="text-xs text-ember"
            onClick={() => onChange("")}
          >
            Hapus
          </button>
        )}
      </div>
      <p className="mt-1 text-xs text-stone">
        {working ? (
          <span role="status">Mengompres ke WebP dan mengunggah…</span>
        ) : (
          "JPG, PNG, WebP atau HEIC (jika didukung HP). Maks. 20 MB, dikonversi ke WebP hingga 1 MB."
        )}
      </p>
      {result && result.url === value && !working && (
        <p role="status" className="mt-1 text-xs text-ember">
          WebP tersimpan · {Math.ceil(result.bytes / 1024)} KB
        </p>
      )}
      {err && (
        <p role="alert" className="mt-1 text-xs text-ember">
          {err}
        </p>
      )}
    </div>
  );
}

function ListEditor({
  items,
  cfg,
  onChange,
  upload,
  testId,
}: {
  items: any[];
  cfg: (typeof LISTS)[string];
  onChange: (v: any[]) => void;
  upload: (f: File) => Promise<PhotoResult>;
  testId: string;
}) {
  return (
    <div className="grid gap-3" data-testid={`list-${testId}`}>
      {items.map((it, i) => (
        <div
          key={i}
          className="grid gap-3 rounded-2xl border border-ink/10 bg-white/60 p-4"
        >
          {cfg.fields.map(([k, l, t]) =>
            t === "image" ? (
              <ImageField
                key={k}
                label={l}
                value={get(it, k)}
                onUpload={upload}
                onChange={(v) =>
                  onChange(
                    items.map((x, j) => (j === i ? setPath(x, k, v) : x)),
                  )
                }
                testId={`${testId}-${i}-${k}`}
              />
            ) : (
              <label key={k}>
                <span className="label">{l}</span>
                {t === "textarea" ? (
                  <textarea
                    className="field"
                    rows={2}
                    value={get(it, k) || ""}
                    onChange={(e) =>
                      onChange(
                        items.map((x, j) =>
                          j === i ? setPath(x, k, e.target.value) : x,
                        ),
                      )
                    }
                  />
                ) : (
                  <input
                    className="field"
                    type={t || "text"}
                    value={get(it, k) || ""}
                    onChange={(e) =>
                      onChange(
                        items.map((x, j) =>
                          j === i ? setPath(x, k, e.target.value) : x,
                        ),
                      )
                    }
                    data-testid={`${testId}-${i}-${k}`}
                  />
                )}
              </label>
            ),
          )}
          <div className="flex flex-wrap gap-2 justify-end">
            {[-1, 1].map((step) => (
              <button
                type="button"
                className="chip text-xs"
                key={step}
                disabled={!items[i + step]}
                onClick={() => {
                  const next = items.slice();
                  next.splice(i + step, 0, ...next.splice(i, 1));
                  onChange(next);
                }}
              >
                {step < 0 ? "Naik" : "Turun"}
              </button>
            ))}
            <button
              type="button"
              className="inline-flex items-center gap-1 justify-self-end text-xs text-ember"
              onClick={() => onChange(items.filter((_, j) => j !== i))}
              data-testid={`${testId}-${i}-remove`}
            >
              <Trash2 size={14} />
              Hapus
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        className="btn-ghost justify-self-start py-2"
        onClick={() => onChange([...items, structuredClone(cfg.blank)])}
        data-testid={`${testId}-add`}
      >
        <Plus size={15} />
        Tambah
      </button>
    </div>
  );
}
