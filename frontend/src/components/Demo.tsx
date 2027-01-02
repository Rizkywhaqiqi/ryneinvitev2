import { useState } from "react";
import { api } from "../lib/api";
const groups: Record<string, string[][]> = {
  hosts: [
    ["name", "Nama panggilan"],
    ["full_name", "Nama lengkap"],
    ["parents", "Orang tua"],
    ["photo", "Foto"],
  ],
  events: [
    ["name", "Nama acara"],
    ["date", "Tanggal"],
    ["start", "Mulai"],
    ["end", "Selesai"],
    ["timezone", "Zona waktu"],
    ["venue.name", "Tempat"],
    ["venue.address", "Alamat"],
    ["venue.map_url", "Peta"],
  ],
  gallery: [
    ["src", "Foto"],
    ["caption", "Keterangan"],
  ],
  rundown: [
    ["event", "Acara"],
    ["time", "Jam"],
    ["end", "Selesai"],
    ["title", "Kegiatan"],
    ["description", "Keterangan"],
  ],
  story: [
    ["year", "Tahun"],
    ["title", "Judul"],
    ["text", "Cerita"],
  ],
  accounts: [
    ["bank", "Bank fiktif"],
    ["number", "Nomor contoh"],
    ["holder", "Nama contoh"],
  ],
};
export default function Demo({
  theme,
  set,
}: {
  theme: any;
  set: (x: any) => void;
}) {
  const d = theme.demo_json || {},
    [msg, note] = useState(""),
    [busy, lock] = useState(false);
  const patch = (p: any) =>
    set((old: any) => ({ ...old, demo_json: { ...old.demo_json, ...p } }));
  return (
    <details className="mt-4 rounded-xl border p-4">
      <summary>Data demo</summary>
      <p className="my-3 text-sm text-stone">
        Gunakan data fiktif dan foto yang diizinkan untuk publik. Daftar yang
        diubah menggantikan contoh kategori setelah disimpan.
      </p>
      <p role="status">{msg}</p>
      <fieldset disabled={busy}>
        <label>
          Dress code
          <input
            className="field"
            value={d.dresscode?.text || ""}
            onChange={(e) =>
              patch({ dresscode: { ...d.dresscode, text: e.target.value } })
            }
          />
        </label>
        <label>
          Warna (pisahkan dengan koma)
          <input
            className="field"
            value={(d.dresscode?.colors || []).join(",")}
            onChange={(e) =>
              patch({
                dresscode: {
                  ...d.dresscode,
                  colors: e.target.value.split(","),
                },
              })
            }
          />
        </label>
        {Object.keys(groups).map((k, i) => {
          const list = (k === "accounts" ? d.gift?.accounts : d[k]) || [];
          function commit(a: any[]) {
            patch(
              k === "accounts"
                ? { gift: { ...d.gift, accounts: a } }
                : { [k]: a },
            );
          }
          return (
            <details className="py-3 border-t mt-3" key={k}>
              <summary>
                {
                  ["Profil", "Jadwal", "Galeri", "Rundown", "Kisah", "Hadiah"][
                    i
                  ]
                }{" "}
                · {list.length}
              </summary>
              {list.map((v: any, j: number) => (
                <div
                  className="my-2 grid gap-2 rounded-xl bg-white/60 p-3"
                  key={j}
                >
                  {groups[k].map(([field, label]) => {
                    const [a, b] = field.split(".");
                    function change(val: string) {
                      commit(
                        list.map((o: any, index: number) =>
                          index !== j
                            ? o
                            : { ...o, [a]: b ? { ...o[a], [b]: val } : val },
                        ),
                      );
                    }
                    const value = (b ? v[a]?.[b] : v[a]) || "";
                    return (
                      <label key={field}>
                        {label}
                        {label === "Foto" ? (
                          <>
                            {value && (
                              <img className="h-20" src={value} alt="Demo" />
                            )}
                            <input
                              type="file"
                              className="field"
                              accept="image/jpeg,image/png,image/webp"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                lock(true);
                                note("Mengunggah…");
                                try {
                                  const r = await api(
                                    "/api/admin/themes/" + theme.id + "/asset",
                                    { raw: file, contentType: file.type },
                                  );
                                  change(r.url);
                                  note("Foto siap. Simpan perubahan.");
                                } catch (e: any) {
                                  note(e.message);
                                } finally {
                                  lock(false);
                                }
                              }}
                            />
                          </>
                        ) : (
                          <input
                            className="field"
                            type={
                              a === "date"
                                ? "date"
                                : ["time", "start", "end"].includes(a)
                                  ? "time"
                                  : "text"
                            }
                            value={value}
                            onChange={(e) => change(e.target.value)}
                          />
                        )}
                      </label>
                    );
                  })}
                  <button
                    type="button"
                    className="chip"
                    onClick={() =>
                      commit(
                        list.filter((_: any, index: number) => index !== j),
                      )
                    }
                  >
                    Hapus
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="btn-ghost mt-2"
                onClick={() => commit([...list, {}])}
              >
                Tambah
              </button>
            </details>
          );
        })}
      </fieldset>
    </details>
  );
}
