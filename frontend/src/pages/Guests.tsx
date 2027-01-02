import { ArrowLeft } from "lucide-react";
import { GuestTools } from "../components/GuestTools";
import Checkin from "../components/Checkin";
import { useEffect, useState, useRef } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api, apiUrl, dateID } from "../lib/api";

const ATT: Record<string, string> = {
  hadir: "Hadir",
  tidak: "Tidak hadir",
  ragu: "Ragu",
};
export default function Guests() {
  const { id } = useParams();
  return <GuestList key={id} id={id!} />;
}
function GuestList({ id }: { id: string }) {
  const [params] = useSearchParams();
  const qr = params.get("tab") === "qr";
  const [scanner, toggle] = useState(false);

  const [d, setD] = useState<any>(null);
  const [f, setF] = useState({ name: "", phone: "", group_name: "", pax: 1 });
  const [msg, setMsg] = useState("");
  const [q, search] = useState(""),
    [filter, select] = useState("");
  const request = useRef(0);
  const [loading, fetching] = useState(false);
  const [error, fail] = useState("");
  async function load() {
    const current = ++request.current;
    fetching(true);
    try {
      const updated = await api("/api/invitations/" + id + "/guests");
      if (current === request.current) {
        setD(updated);
        fail("");
      }
    } catch (e: any) {
      if (current === request.current)
        fail(
          e.status
            ? e.message
            : "Koneksi terputus. Periksa jaringan lalu coba lagi.",
        );
    } finally {
      if (current === request.current) fetching(false);
    }
  }
  useEffect(() => {
    toggle(false);
  }, [qr]);
  useEffect(() => {
    load();
  }, [id]);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    try {
      await api(`/api/invitations/${id}/guests`, { body: f });
      setF({ name: "", phone: "", group_name: "", pax: 1 });
      load();
    } catch (x: any) {
      setMsg(x.message);
    }
  };
  if (!d)
    return (
      <div role="status" className="mx-auto max-w-lg text-center p-8">
        {error || "Memuat daftar tamu…"}
        {error && (
          <div className="mt-4">
            <button className="btn-primary" onClick={load} disabled={loading}>
              Coba lagi
            </button>
          </div>
        )}
      </div>
    );
  const history = d.items
    .filter((g: any) => g.checked_in_at)
    .sort(
      (a: any, b: any) =>
        Date.parse(b.checked_in_at) - Date.parse(a.checked_in_at),
    );
  const visible = d.items.filter(
    (g: any) =>
      [g.name, g.phone, g.group_name]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()) &&
      (!filter ||
        (filter === "in"
          ? g.checked_in_at
          : filter === "out"
            ? !g.checked_in_at
            : filter === "none"
              ? !g.attendance
              : g.attendance === filter)),
  );
  const link = (t: string) =>
    `${location.origin}/u/${d.slug}?to=${t}&v=${d.published_revision || 1}`;
  const wa = (g: any) =>
    `https://wa.me/${(g.phone || "").replace(/\D/g, "").replace(/^0/, "62")}?text=${encodeURIComponent(`Kepada Yth. ${g.name},\n\nDengan hormat, kami mengundang Anda melalui tautan berikut:\n${link(g.token)}`)}`;
  return (
    <div className="mx-auto max-w-6xl px-6 pt-12">
      <Link
        to="/dashboard"
        className="inline-flex items-center gap-1.5 text-sm text-stone"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Dasbor
      </Link>
      <h1 className="display mt-3 text-5xl">
        {qr ? "Tiket QR & check-in" : "Kelola tamu"}
      </h1>
      {error && (
        <p
          role="alert"
          className="my-4 rounded-xl p-4 bg-amber-50 text-amber-950"
        >
          {error} Data terakhir masih ditampilkan.{" "}
          <button className="underline" onClick={load} disabled={loading}>
            Coba lagi
          </button>
        </p>
      )}
      {d.qr_enabled && (
        <nav className="mt-5 flex flex-wrap gap-2">
          <Link className={"chip " + (!qr ? "chip-on" : "")} to={"/tamu/" + id}>
            Daftar tamu
          </Link>
          <Link
            className={"chip " + (qr ? "chip-on" : "")}
            to={"/tamu/" + id + "?tab=qr"}
          >
            Tiket QR & check-in
          </Link>
        </nav>
      )}
      {d.status !== "published" && (
        <p
          className="mt-4 rounded-2xl bg-ember/10 p-3 text-sm text-ember"
          data-testid="guests-unpublished-note"
        >
          Undangan belum terbit. Tautan tamu dapat dibuka setelah undangan
          diterbitkan.
        </p>
      )}
      <div className="stats">
        {[
          ["Tamu terdaftar", d.items.length],
          [
            "Konfirmasi hadir",
            d.attending ??
              d.rsvp.reduce(
                (a: number, r: any) =>
                  a + (r.attendance === "hadir" ? r.pax : 0),
                0,
              ),
          ],
          ["Belum menjawab", d.items.filter((g: any) => !g.attendance).length],
          [
            "Check-in",
            d.items.filter((g: any) => g.checked_in_at).length +
              (d.qr_enabled ? " / " + (d.qr_limit ?? 10000) : ""),
          ],
        ].map(([label, val]) => (
          <div key={label}>
            {label}
            <strong>{val}</strong>
          </div>
        ))}
      </div>
      {qr && d.qr_enabled && (
        <>
          <section className="glass p-5 mt-5">
            <div className="flex items-center gap-3 flex-wrap justify-between">
              <h2 className="font-display text-3xl">
                {d.qr_active ? "Tiket aktif" : "Tiket belum aktif"}
              </h2>
              <button className="chip" onClick={load} disabled={loading}>
                {loading ? "Memperbarui…" : "Perbarui data"}
              </button>
            </div>
            <p className="text-sm my-3">
              {d.qr_active
                ? "Bagikan tautan pribadi dari daftar tamu. Satu tiket berlaku untuk satu rombongan."
                : "Aktifkan tiket di editor, simpan, lalu terbitkan undangan. Draf tidak mengubah tiket yang sudah dibagikan."}
            </p>
            <progress
              aria-label="Kuota check-in"
              className="w-full h-2"
              max={Math.max(1, d.qr_limit ?? 10000)}
              value={history.length}
            />
            <p className="text-sm mt-2">
              {Math.max(0, (d.qr_limit ?? 10000) - history.length)} check-in
              tersisa · {d.items.length - history.length} rombongan belum masuk
            </p>
            <div className="flex gap-2 flex-wrap mt-4">
              {d.qr_active && (
                <button
                  className="btn-primary"
                  onClick={() => {
                    toggle(!scanner);
                    if (!scanner)
                      requestAnimationFrame(() =>
                        document
                          .getElementById("scanner")
                          ?.scrollIntoView({ block: "start" }),
                      );
                  }}
                >
                  {scanner ? "Tutup pemindai" : "Buka pemindai"}
                </button>
              )}
              <Link className="btn-ghost" to={"/editor/" + id + "#tiket-qr"}>
                Atur tiket
              </Link>
              <Link className="btn-ghost" to={"/tamu/" + id}>
                Tambah & bagikan
              </Link>
            </div>
          </section>
          {scanner && d.qr_active && (
            <Checkin key={id} title={d.slug} id={id!} reload={load} />
          )}
          <details className="glass mt-4 p-5">
            <summary className="cursor-pointer font-semibold">
              Riwayat check-in · {history.length}
            </summary>
            {!history.length && (
              <p className="mt-3">Belum ada tiket yang dipakai.</p>
            )}
            {history.map((g: any) => (
              <div
                key={g.id}
                className="flex flex-wrap items-center justify-between py-3 gap-2 border-b [overflow-wrap:anywhere]"
              >
                <div className="break-words">
                  <strong>{g.name}</strong> · {g.pax} orang
                  <p className="text-sm">
                    {new Date(g.checked_in_at).toLocaleString("id-ID")}
                  </p>
                </div>
                <button
                  className="chip"
                  onClick={() =>
                    window.dispatchEvent(
                      new CustomEvent("ryne-edit", { detail: g }),
                    )
                  }
                >
                  Koreksi
                </button>
              </div>
            ))}
          </details>
        </>
      )}
      {msg && qr && <p role="alert">{msg}</p>}
      <GuestTools id={id!} data={d} reload={load} qr={qr} />
      {(!qr || !d.qr_enabled) && (
        <>
          <form
            onSubmit={add}
            className="glass mt-8 grid gap-3 p-6 md:grid-cols-[2fr_1.4fr_1fr_.6fr_auto]"
          >
            <input
              className="field"
              required
              placeholder="Nama tamu"
              value={f.name}
              onChange={(e) => setF({ ...f, name: e.target.value })}
              data-testid="guest-name"
            />
            <input
              className="field"
              placeholder="No. WhatsApp"
              value={f.phone}
              onChange={(e) => setF({ ...f, phone: e.target.value })}
              data-testid="guest-phone"
            />
            <input
              className="field"
              placeholder="Grup"
              value={f.group_name}
              onChange={(e) => setF({ ...f, group_name: e.target.value })}
              data-testid="guest-group"
            />
            <input
              className="field"
              aria-label="Jumlah orang"
              type="number"
              min={1}
              max={10}
              value={f.pax}
              onChange={(e) => setF({ ...f, pax: +e.target.value })}
              data-testid="guest-pax"
            />
            <button className="btn-primary" data-testid="guest-add">
              Tambah
            </button>
          </form>
          {msg && (
            <p className="mt-3 text-sm text-ember" data-testid="guest-msg">
              {msg}
            </p>
          )}
          <div className="mt-4 flex items-center justify-between text-sm text-stone">
            <span data-testid="guest-count">
              {d.items.length} tamu
              {` dari ${d.guest_limit ?? 1000}`}
            </span>
            <a
              className="btn-ghost py-2"
              href={apiUrl(`/api/invitations/${id}/guests-export`)}
              data-testid="guest-export"
            >
              Ekspor CSV
            </a>
          </div>
          <div className="grid gap-3 mt-4 sm:grid-cols-2">
            <input
              className="field"
              type="search"
              aria-label="Cari tamu"
              placeholder="Cari nama, grup, atau telepon"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
            <select
              className="field"
              aria-label="Filter kehadiran"
              value={filter}
              onChange={(e) => select(e.target.value)}
            >
              <option value="">Semua status</option>
              <option value="none">Belum menjawab</option>
              <option value="out">Belum check-in</option>
              <option value="in">Sudah check-in</option>
              {Object.entries(ATT).map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div className="glass mt-4 overflow-x-auto p-2 mobile-list">
            {!visible.length && (
              <p className="p-4 text-stone">Tidak ada tamu yang sesuai.</p>
            )}
            <table
              className="w-full min-w-[720px] text-sm"
              data-testid="guest-table"
            >
              <thead>
                <tr className="text-left text-stone">
                  <th className="p-3 font-normal">Nama</th>
                  <th className="p-3 font-normal">Grup</th>
                  <th className="p-3 font-normal">RSVP</th>
                  <th className="p-3 font-normal">Tautan</th>
                  <th className="p-3" />
                </tr>
              </thead>
              <tbody>
                {visible.map((g: any) => (
                  <tr
                    key={g.id}
                    className="border-t border-ink/10"
                    data-testid={`guest-row-${g.id}`}
                  >
                    <td className="p-3">
                      {g.name}
                      <span className="block text-xs text-stone">
                        {g.pax} orang · {g.phone || "Tanpa nomor"} ·{" "}
                        {dateID(g.created_at)}
                      </span>
                    </td>
                    <td className="p-3" data-label="Grup">
                      {g.group_name || "—"}
                    </td>
                    <td className="p-3" data-label="RSVP">
                      {g.attendance
                        ? `${ATT[g.attendance]} (${g.rsvp_pax})`
                        : "—"}
                      {g.checked_in_at && (
                        <span className="block text-xs text-ember">
                          Check-in ·{" "}
                          {new Date(g.checked_in_at).toLocaleTimeString(
                            "id-ID",
                          )}
                        </span>
                      )}
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          className="chip"
                          onClick={() =>
                            window.dispatchEvent(
                              new CustomEvent("ryne-edit", { detail: g }),
                            )
                          }
                        >
                          {g.checked_in_at ? "Koreksi" : "Edit"}
                        </button>
                        <button
                          className="chip bg-white/60 py-1 text-xs"
                          onClick={() =>
                            navigator.clipboard
                              .writeText(link(g.token))
                              .then(() => setMsg("Tautan disalin."))
                              .catch(() => setMsg("Gagal menyalin tautan."))
                          }
                          data-testid={`guest-copy-${g.id}`}
                        >
                          Salin
                        </button>
                        <a
                          className="chip bg-white/60 py-1 text-xs"
                          href={wa(g)}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid={`guest-wa-${g.id}`}
                        >
                          WhatsApp
                        </a>
                      </div>
                    </td>
                    <td className="p-3 text-right">
                      <button
                        className="text-xs text-ember"
                        onClick={async () => {
                          try {
                            if (confirm(`Hapus ${g.name}?`)) {
                              await api(
                                `/api/invitations/${id}/guests/${g.id}`,
                                {
                                  method: "DELETE",
                                },
                              );
                              load();
                            }
                          } catch (e: any) {
                            setMsg(e.message);
                          }
                        }}
                        disabled={!!g.checked_in_at}
                        data-testid={`guest-delete-${g.id}`}
                      >
                        Hapus
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-10 grid gap-5 md:grid-cols-2">
            <div className="glass p-6">
              <h2 className="font-display text-3xl">RSVP masuk</h2>
              <ul className="mt-4 grid gap-2 text-sm" data-testid="rsvp-list">
                {d.rsvp.map((r: any, i: number) => (
                  <li
                    key={i}
                    className="flex justify-between border-t border-ink/10 pt-2"
                  >
                    <span>{r.name}</span>
                    <span className="text-stone">
                      {ATT[r.attendance]} · {r.pax}
                      <small className="block">
                        {new Date(r.updated_at || r.created_at).toLocaleString(
                          "id-ID",
                        )}
                      </small>
                    </span>
                  </li>
                ))}
                {!d.rsvp.length && <li className="text-stone">Belum ada.</li>}
              </ul>
            </div>
            <div className="glass p-6">
              <h2 className="font-display text-3xl">Ucapan tamu</h2>
              <ul className="mt-4 grid gap-3 text-sm" data-testid="wish-list">
                {d.wishes.map((w: any) => (
                  <li key={w.id} className="border-t border-ink/10 pt-2">
                    <b>{w.name}</b>{" "}
                    <span className="text-xs text-stone">
                      {dateID(w.created_at)}
                    </span>
                    <p className="text-stone">{w.message}</p>
                    <button
                      className="chip mt-2"
                      onClick={async () => {
                        try {
                          await api(
                            "/api/invitations/" + id + "/wishes/" + w.id,
                            {
                              method: "PUT",
                              body: { hidden: !w.hidden },
                            },
                          );
                          await load();
                        } catch (e: any) {
                          setMsg(e.message);
                        }
                      }}
                    >
                      {w.hidden ? "Tampilkan kembali" : "Sembunyikan"}
                    </button>
                  </li>
                ))}
                {!d.wishes.length && <li className="text-stone">Belum ada.</li>}
              </ul>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
