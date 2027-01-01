import { Operations } from "../components/Operations";
import Support from "../components/Support";
import { AdminMusicLibrary } from "../components/MusicLibrary";
import { FilePick } from "../components/FilePick";
import { useEffect, useState } from "react";
import { Link, NavLink, Route, Routes } from "react-router-dom";
import { api, apiUrl, dateID, rupiah } from "../lib/api";
import { useApp } from "../lib/app";
import InvitationFrame from "../components/InvitationFrame";

const tabs = [
  ["", "Ringkasan"],
  ["template", "Template & Tema"],
  ["musik", "Music Library"],
  ["konfigurasi", "Paket & Kategori"],
  ["pengguna", "Pelanggan"],
  ["undangan", "Undangan"],
  ["pesanan", "Pesanan"],
  ["mitra", "Penjualan & mitra"],
  ["bantuan", "Bantuan"],
  ["email", "Email"],
  ["audit", "Audit"],
];

export default function Admin() {
  return (
    <div className="mx-auto max-w-6xl px-6 pt-12">
      <p className="eyebrow">Superadmin</p>
      <h1 className="display mt-2 text-6xl">Operasional</h1>
      <nav
        className="mt-8 flex gap-1 overflow-x-auto pb-2"
        aria-label="Modul admin"
      >
        {tabs.map(([to, l]) => (
          <NavLink
            ref={(el) => {
              if (el?.getAttribute("aria-current"))
                el.scrollIntoView({ inline: "nearest", block: "nearest" });
            }}
            key={to}
            end
            to={`/admin${to ? "/" + to : ""}`}
            data-testid={`admin-tab-${to || "ringkasan"}`}
            className={({ isActive }) =>
              `chip whitespace-nowrap ${isActive ? "chip-on" : "bg-white/50 hover:bg-white"}`
            }
          >
            {l}
          </NavLink>
        ))}
      </nav>
      <div className="mt-8">
        <Routes>
          <Route index element={<Overview />} />
          <Route path="mitra" element={<Operations />} />
          <Route path="template" element={<Templates />} />
          <Route path="musik" element={<AdminMusicLibrary />} />
          <Route path="konfigurasi" element={<Config />} />
          <Route path="pengguna" element={<Users />} />
          <Route
            path="undangan"
            element={
              <Table
                path="/api/admin/invitations"
                cols={[
                  ["title", "Judul"],
                  ["category_code", "Kategori"],
                  ["created_at", "Dibuat", "date"],
                  ["email", "Pemilik"],
                  ["package_code", "Paket"],
                  ["entitlement_status", "Hak"],
                  ["source", "Sumber"],
                  ["status", "Status"],
                  ["theme_name", "Tema"],
                  ["slug", "Alamat"],
                  ["active_until", "Hingga", "date"],
                ]}
              />
            }
          />
          <Route
            path="pesanan"
            element={
              <Table
                path="/api/admin/orders"
                cols={[
                  ["invoice_number", "Invoice"],
                  ["service", "Layanan"],
                  ["coupon_code", "Kupon"],
                  ["email", "Pelanggan"],
                  ["package_code", "Paket"],
                  ["promo_applied", "Promo (1 = ya)"],
                  ["discount_total", "Potongan", "rp"],
                  ["total", "Total", "rp"],
                  ["paid_at", "Dibayar", "date"],
                  ["status", "Status"],
                  ["created_at", "Dibuat", "date"],
                ]}
              />
            }
          />
          <Route path="bantuan" element={<Support admin />} />
          <Route
            path="email"
            element={
              <>
                <p className="mb-4 text-sm">
                  250 email terbaru. Status accepted berarti Brevo menerima
                  permintaan pengiriman. Penerimaan di kotak masuk belum
                  dikonfirmasi.
                </p>
                <Table
                  path="/api/admin/emails"
                  cols={[
                    ["created_at", "Waktu", "date"],
                    ["invoice_number", "Tagihan"],
                    ["kind", "Jenis"],
                    ["status", "Status"],
                    ["attempts", "Percobaan"],
                    ["http_status", "HTTP"],
                  ]}
                />
              </>
            }
          />
          <Route
            path="audit"
            element={
              <Table
                path="/api/admin/audit"
                cols={[
                  ["created_at", "Waktu", "date"],
                  ["actor_email", "Aktor"],
                  ["action", "Aksi"],
                  ["target", "Target"],
                  ["detail", "Detail"],
                ]}
              />
            }
          />
        </Routes>
      </div>
    </div>
  );
}

function Overview() {
  const [d, setD] = useState<any>(null);
  const [fail, setFail] = useState("");
  useEffect(() => {
    api("/api/admin/overview")
      .then(setD)
      .catch((e) => setFail(e.message));
  }, []);
  if (fail) return <p role="alert">{fail}</p>;
  if (!d) return <p className="text-stone">Memuat…</p>;
  const cards = [
    ["DOKU", d.payment_mode || "Nonaktif"],
    ["Brevo", d.mail_mode || "Nonaktif"],
    ["Hak menunggu", d.entitlements.pending || 0],
    ["Komplimen", d.entitlements.complimentary || 0],
    ["Pesanan", d.orders.total],
    ["Semua undangan", d.invitations.total],
    ["Superadmin", d.users.admins || 0],
    ["Hak aktif", d.entitlements.active || 0],
    [
      "Master template",
      (d.storage.template_bytes / 1048576).toFixed(1) + " MB",
    ],
    ["Pendapatan terverifikasi", rupiah(d.orders.revenue)],
    ["Pesanan lunas", d.orders.paid || 0],
    ["Pesanan menunggu", d.orders.pending || 0],
    ["Pelanggan", d.users.total],
    ["Undangan terbit", d.invitations.published || 0],
    ["Draf", d.invitations.draft || 0],
    ["Sisa kuota promo", `${d.promotion.remaining} / ${d.promotion.quota}`],
    ["Penyimpanan media", `${(d.storage.media_bytes / 1048576).toFixed(1)} MB`],
  ];
  return (
    <div>
      {!d.payments_enabled && (
        <p
          className="mb-5 rounded-2xl bg-ember/10 p-4 text-sm text-ember"
          data-testid="admin-payments-disabled"
        >
          Checkout DOKU untuk pelanggan belum aktif. Periksa mode, akses, dan
          konfigurasi pembayaran.
        </p>
      )}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {cards.map(([l, v]) => (
          <div
            key={l as string}
            className="glass p-5"
            data-testid={`admin-stat-${(l as string).toLowerCase().replace(/\s/g, "-")}`}
          >
            <p className="text-xs text-stone">{l}</p>
            <p className="mt-2 font-display text-xl md:text-2xl break-words">
              {v}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

function Templates() {
  const [d, setD] = useState<any>(null);
  const [msg, setMsg] = useState<any>(null);
  const [preview, setPreview] = useState("");
  const load = () => api("/api/admin/templates").then(setD);
  useEffect(() => {
    load();
  }, []);
  const upload = async (url: string, file?: File) => {
    if (!file) return;
    setMsg(null);
    try {
      setMsg(await api(url, { raw: file, contentType: "application/zip" }));
      load();
    } catch (e: any) {
      setMsg({ error: e.message });
    }
  };
  const act = async (url: string) => {
    try {
      const r = await api(url, { method: "POST" });
      if (r.url) setPreview(r.url);
      else load();
    } catch (e: any) {
      setMsg({ error: e.message });
    }
  };
  const spec = async (id: string, slug: string) => {
    const r = await api(`/api/admin/themes/${id}/spec`, { method: "POST" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(r, null, 2)], { type: "application/json" }),
    );
    a.download = `${slug}-asset-spec.json`;
    a.click();
  };
  if (!d) return <p className="text-stone">Memuat…</p>;
  return (
    <div className="grid gap-8">
      <div className="glass flex flex-wrap items-center gap-4 p-6">
        <div className="flex-1">
          <p className="font-semibold">Impor Master Template (ZIP)</p>
          <p className="text-sm text-stone">
            Divalidasi, dikarantina, lalu perlu disetujui sebelum dapat
            dipublikasikan. Lihat{" "}
            <a
              className="underline"
              href="/docs/TEMPLATE_CONTRACT.md"
              target="_blank"
            >
              kontrak template
            </a>{" "}
            dan{" "}
            <a className="underline" href="/docs/serat-1.0.0-example.zip">
              contoh master
            </a>
            .
          </p>
        </div>
        <FilePick
          accept=".zip"
          onChange={(e) =>
            upload("/api/admin/templates/import", e.target.files?.[0])
          }
          data-testid="admin-import-master"
        />
      </div>
      {msg && (
        <pre
          className="overflow-x-auto rounded-2xl bg-white/70 p-4 text-xs"
          data-testid="admin-import-result"
        >
          {msg.report?.map((f: any, i: number) => (
            <span key={i} className="block whitespace-normal">
              {f.slot} · {f.status} {f.note}
            </span>
          )) ?? JSON.stringify(msg, null, 2)}
        </pre>
      )}
      {d.templates.map((t: any) => (
        <section
          key={t.id}
          className="glass p-6"
          data-testid={`admin-master-${t.slug}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-display text-3xl">{t.name}</h3>
            <label className="text-sm">
              Impor Theme Asset Pack{" "}
              <FilePick
                accept=".zip"
                onChange={(e) =>
                  upload(
                    `/api/admin/templates/${t.id}/themes/import`,
                    e.target.files?.[0],
                  )
                }
                data-testid={`admin-import-theme-${t.slug}`}
              />
            </label>
          </div>
          <p className="eyebrow mt-5">Versi</p>
          {d.versions
            .filter((v: any) => v.template_id === t.id)
            .map((v: any) => (
              <div
                key={v.id}
                className="mt-2 flex flex-wrap items-center gap-3 border-t border-ink/10 pt-2 text-sm"
                data-testid={`admin-version-${v.id}`}
              >
                <b>v{v.version}</b>
                <span className="rounded-full bg-mist px-2 py-0.5 text-xs">
                  {v.status}
                </span>
                <span className="text-stone">
                  {(v.total_bytes / 1024).toFixed(0)} KB ·{" "}
                  {v.review_json.length} temuan · Diunggah{" "}
                  {dateID(v.created_at)}{" "}
                  {v.approved_at && "· Disetujui " + dateID(v.approved_at)}
                </span>
                <button
                  className="chip py-1 text-xs"
                  onClick={() => act(`/api/admin/versions/${v.id}/preview`)}
                  data-testid={`admin-version-preview-${v.id}`}
                >
                  Pratinjau
                </button>
                {v.status === "quarantined" && (
                  <>
                    <button
                      className="chip py-1 text-xs"
                      onClick={() => act(`/api/admin/versions/${v.id}/approve`)}
                      data-testid={`admin-version-approve-${v.id}`}
                    >
                      Setujui
                    </button>
                    <button
                      className="chip py-1 text-xs"
                      onClick={() => act(`/api/admin/versions/${v.id}/reject`)}
                    >
                      Tolak
                    </button>
                  </>
                )}
                {v.review_json.length > 0 && (
                  <details className="w-full text-xs">
                    <summary>Temuan review kode</summary>
                    {v.review_json.map((f: any, i: number) => (
                      <p key={i}>
                        {f.file}: {f.rule} — {f.note}
                      </p>
                    ))}
                  </details>
                )}
              </div>
            ))}
          <p className="eyebrow mt-6">Tema</p>
          <div className="mt-2 grid gap-2">
            {d.themes
              .filter((th: any) => th.template_id === t.id)
              .map((th: any) => (
                <div
                  key={th.id}
                  className="flex flex-wrap items-center gap-3 rounded-2xl bg-white/50 p-3 text-sm"
                  data-testid={`admin-theme-${th.slug}`}
                >
                  <img
                    src={apiUrl(th.thumbnail_url || "")}
                    alt=""
                    className="h-14 w-10 rounded-lg object-cover"
                  />
                  <b>{th.name}</b>
                  <span className="text-stone">
                    {th.category_code} · {th.collection} · v{th.version}
                  </span>
                  <span className="rounded-full bg-mist px-2 py-0.5 text-xs">
                    {th.status}
                  </span>
                  <div className="ml-auto flex flex-wrap gap-1.5">
                    <Link
                      className="chip py-1 text-xs"
                      to={`/admin/studio/${th.id}`}
                      data-testid={`admin-theme-studio-${th.slug}`}
                    >
                      Studio
                    </Link>
                    <button
                      className="chip py-1 text-xs"
                      onClick={() =>
                        act(
                          `/api/admin/themes/${th.id}/${th.status === "published" ? "unpublish" : "publish"}`,
                        )
                      }
                      data-testid={`admin-theme-toggle-${th.slug}`}
                    >
                      {th.status === "published" ? "Unpublish" : "Publish"}
                    </button>
                    <button
                      className="chip py-1 text-xs"
                      onClick={() =>
                        act(`/api/admin/themes/${th.id}/duplicate`)
                      }
                      data-testid={`admin-theme-duplicate-${th.slug}`}
                    >
                      Duplikat
                    </button>
                    <button
                      className="chip py-1 text-xs"
                      onClick={() => spec(th.id, th.slug)}
                      data-testid={`admin-theme-spec-${th.slug}`}
                    >
                      Spesifikasi aset
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </section>
      ))}
      {preview && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-ink/60 p-4"
          onClick={() => setPreview("")}
        >
          <div className="phone w-[390px]" onClick={(e) => e.stopPropagation()}>
            <InvitationFrame
              src={preview}
              title="Pratinjau versi"
              className="h-[720px] w-full bg-white"
              testId="admin-version-preview-frame"
            />
          </div>
        </div>
      )}
    </div>
  );
}

function Config() {
  const { refreshConfig } = useApp();
  const [d, setD] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [fail, setFail] = useState("");
  useEffect(() => {
    api("/api/admin/config")
      .then(setD)
      .catch((e) => setFail(e.message));
  }, []);
  if (fail) return <p role="alert">{fail}</p>;
  if (!d) return <p className="text-stone">Memuat…</p>;
  const setP = (i: number, k: string, v: string) => {
    const p = [...d.packages];
    p[i] = { ...p[i], [k]: v === "" ? null : Number(v) };
    setD({ ...d, packages: p });
  };
  const save = async () => {
    setMsg("");
    try {
      await api("/api/admin/config", {
        method: "PUT",
        body: { packages: d.packages, promotion: d.promotion },
      });
      setMsg("Tersimpan");
      refreshConfig();
    } catch (e: any) {
      setMsg(e.message);
    }
  };
  const cols = [
    ["normal_price", "Harga normal"],
    ["launch_price", "Harga peluncuran"],
    ["guest_limit", "Batas tamu"],
    ["qr_enabled", "QR (0/1)"],
    ["qr_limit", "Kuota QR"],
    ["storage_mb", "Penyimpanan (MB)"],
    ["music_upload", "Musik (0/1)"],
    ["active_days", "Masa aktif (hari)"],
  ];
  return (
    <div className="grid gap-6 grid-cols-1">
      <div className="glass mobile-list min-w-0 overflow-x-auto p-4">
        <table
          className="w-full min-w-[900px] text-sm"
          data-testid="admin-packages-table"
        >
          <thead>
            <tr className="text-left text-stone">
              <th className="p-2 font-normal">Paket</th>
              {cols.map(([k, l]) => (
                <th key={k} className="p-2 font-normal">
                  {l}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {d.packages.map((p: any, i: number) => (
              <tr key={p.code} className="border-t border-ink/10">
                <td className="p-2 font-semibold">
                  {p.name}
                  <small className="block">
                    {p.design_count} desain tersedia
                  </small>
                </td>
                {cols.map(([k, l]) => (
                  <td key={k} data-label={l} className="p-1">
                    <input
                      aria-label={p.name + " " + l}
                      type="number"
                      min="0"
                      className="field px-2 py-1.5"
                      value={p[k] ?? ""}
                      placeholder="—"
                      onChange={(e) => setP(i, k, e.target.value)}
                      data-testid={`pkg-${p.code}-${k}`}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-stone">
          Kosongkan batas untuk "belum ditetapkan". Perubahan berlaku untuk
          pembelian baru.
        </p>
      </div>
      <div className="glass grid gap-4 p-6 md:grid-cols-4">
        <p className="font-semibold md:col-span-4">
          Promo peluncuran · terpakai {d.promotion_state.paid}, dicadangkan{" "}
          {d.promotion_state.reserved}, sisa {d.promotion_state.remaining}
        </p>
        {[
          ["quota", "Kuota"],
          ["active", "Aktif (0/1)"],
          ["reservation_minutes", "Masa cadangan (menit)"],
        ].map(([k, l]) => (
          <label key={k}>
            <span className="label">{l}</span>
            <input
              className="field"
              value={d.promotion[k]}
              onChange={(e) =>
                setD({
                  ...d,
                  promotion: { ...d.promotion, [k]: Number(e.target.value) },
                })
              }
              data-testid={`promo-${k}`}
            />
          </label>
        ))}
      </div>
      <button
        className="btn-primary justify-self-start"
        onClick={save}
        data-testid="admin-config-save"
      >
        Simpan konfigurasi
      </button>
      {msg && (
        <p className="text-sm" data-testid="admin-config-msg">
          {msg}
        </p>
      )}
      <div className="glass p-5">
        <h2 className="font-display text-2xl">Kategori acara</h2>
        <p className="text-sm text-stone">
          Kategori nonaktif disembunyikan dari katalog. Simpan setiap kategori
          secara terpisah.
        </p>
        {d.categories.map((c: any) => (
          <Category key={c.code} category={c} refresh={refreshConfig} />
        ))}
      </div>
    </div>
  );
}

function Users() {
  const [g, setG] = useState({
    email: "",
    package_code: "essential",
    note: "",
  });
  const [msg, setMsg] = useState("");
  const grant = async () => {
    setMsg("");
    try {
      await api("/api/admin/entitlements/grant", { body: g });
      setMsg("Hak undangan komplimen diberikan dan tercatat di audit.");
    } catch (e: any) {
      setMsg(e.message);
    }
  };
  return (
    <div className="grid gap-6 grid-cols-1">
      <div className="glass grid gap-3 p-6 md:grid-cols-[2fr_1fr_2fr_auto]">
        <p className="font-semibold md:col-span-4">
          Beri hak undangan komplimen (tanpa pembayaran, tercatat di audit)
        </p>
        <input
          className="field"
          placeholder="Email pelanggan"
          value={g.email}
          onChange={(e) => setG({ ...g, email: e.target.value })}
          data-testid="grant-email"
        />
        <select
          className="field"
          value={g.package_code}
          onChange={(e) => setG({ ...g, package_code: e.target.value })}
          data-testid="grant-package"
        >
          <option value="essential">Essential</option>
          <option value="alive">Alive</option>
          <option value="story">Story</option>
        </select>
        <input
          className="field"
          placeholder="Alasan"
          value={g.note}
          onChange={(e) => setG({ ...g, note: e.target.value })}
          data-testid="grant-note"
        />
        <button
          className="btn-primary"
          onClick={grant}
          data-testid="grant-submit"
        >
          Berikan
        </button>
        {msg && (
          <p className="text-sm md:col-span-4" data-testid="grant-msg">
            {msg}
          </p>
        )}
      </div>
      <Table
        path="/api/admin/users"
        cols={[
          ["email", "Email"],
          ["name", "Nama"],
          ["role", "Peran"],
          ["status", "Status"],
          ["invitations", "Undangan"],
          ["paid_orders", "Pesanan lunas"],
          ["created_at", "Terdaftar", "date"],
        ]}
      />
    </div>
  );
}

function Category({
  category,
  refresh,
}: {
  category: any;
  refresh: () => Promise<void>;
}) {
  const [c, set] = useState(category),
    [busy, working] = useState(false),
    [msg, notify] = useState("");
  const [sample, change] = useState(JSON.stringify(c.sample_json, null, 2));
  const [fields, setFields] = useState(c.fields_json.join(", "));
  const save = async () => {
    working(true);
    notify("");
    try {
      const sample_json = JSON.parse(sample);
      const fields_json = Array.from(
        new Set(
          fields
            .split(",")
            .map((v: string) => v.trim())
            .filter(Boolean),
        ),
      );
      await api("/api/admin/config", {
        method: "PUT",
        body: { categories: [{ ...c, sample_json, fields_json }] },
      });
      notify("Kategori tersimpan.");
      await refresh();
    } catch (e: any) {
      notify(
        e instanceof SyntaxError
          ? "Data contoh harus berformat JSON yang valid."
          : e.message,
      );
    } finally {
      working(false);
    }
  };
  return (
    <details className="mt-4 border-t py-3">
      <summary className="cursor-pointer">
        {c.name} · {c.active ? "Aktif" : "Tersembunyi"}
      </summary>
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <label>
          Nama
          <input
            className="field"
            value={c.name}
            onChange={(e) => set({ ...c, name: e.target.value })}
          />
        </label>
        <label>
          Urutan
          <input
            className="field"
            type="number"
            value={c.sort}
            onChange={(e) => set({ ...c, sort: Number(e.target.value) })}
          />
        </label>
        {Object.keys(c.labels_json).map((k) => (
          <label key={k}>
            Label {k}
            <input
              className="field"
              value={c.labels_json[k]}
              onChange={(e) =>
                set({
                  ...c,
                  labels_json: { ...c.labels_json, [k]: e.target.value },
                })
              }
            />
          </label>
        ))}
        <label className="md:col-span-2">
          Kolom editor, pisahkan dengan koma
          <input
            className="field"
            value={fields}
            onChange={(e) => setFields(e.target.value)}
          />
        </label>
        <label className="md:col-span-2">
          Data contoh (JSON)
          <textarea
            className="field font-mono text-sm"
            rows={7}
            value={sample}
            onChange={(e) => change(e.target.value)}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={!!c.active}
            onChange={(e) => set({ ...c, active: Number(e.target.checked) })}
          />{" "}
          Tampil di katalog
        </label>
        <button className="btn-primary" disabled={busy} onClick={save}>
          Simpan kategori
        </button>
        <p role="status">{msg}</p>
      </div>
    </details>
  );
}
function Table({ path, cols }: { path: string; cols: string[][] }) {
  const [items, setItems] = useState<any[] | null>(null),
    [error, setError] = useState(""),
    [search, setSearch] = useState(""),
    [tick, reload] = useState(0);
  useEffect(() => {
    let alive = true;
    setItems(null);
    setError("");
    setSearch("");
    api(path)
      .then((r) => {
        if (alive) setItems(r.items);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [path, tick]);
  const fmt = (v: any, t?: string) =>
    v == null
      ? "—"
      : t === "rp"
        ? rupiah(v)
        : t === "date"
          ? new Date(v).toLocaleString("id-ID")
          : typeof v === "object"
            ? JSON.stringify(v)
            : String(v);
  const filtered = (items || []).filter((r) =>
    cols.some(([k, , t]) =>
      fmt(r[k], t).toLowerCase().includes(search.trim().toLowerCase()),
    ),
  );
  return (
    <div className="glass min-w-0 mobile-list overflow-x-auto p-4">
      <div className="flex items-center gap-2 mb-4">
        <input
          type="search"
          className="field min-w-0 max-w-md"
          placeholder="Cari dalam daftar"
          aria-label="Cari dalam daftar"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button className="chip shrink-0" onClick={() => reload(tick + 1)}>
          Muat ulang
        </button>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !items ? (
        <p>Memuat…</p>
      ) : !filtered.length ? (
        <p>{search ? "Tidak ada hasil." : "Belum ada data."}</p>
      ) : (
        <table
          className="w-full min-w-[700px] text-sm"
          data-testid={`admin-table-${path.split("/").pop()}`}
        >
          <thead>
            <tr className="text-left text-stone">
              {cols.map(([k, l]) => (
                <th key={k} className="p-3 font-normal">
                  {l}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((r, i) => (
              <tr key={i} className="border-t border-ink/10">
                {cols.map(([k, l, t]) => (
                  <td
                    key={k}
                    data-label={l}
                    className="p-3 [overflow-wrap:anywhere]"
                  >
                    {fmt(r[k], t)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
