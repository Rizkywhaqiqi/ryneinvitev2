import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import Checkin from "./Checkin";

async function workbook(file: File) {
  const bytes = await file.arrayBuffer(),
    view = new DataView(bytes);
  const u = (i: number) => view.getUint16(i, true),
    n = (i: number) => view.getUint32(i, true);
  let end = bytes.byteLength - 22;
  while (end >= 0 && n(end) !== 0x06054b50) end--;
  if (end < 0 || u(end + 10) > 300) throw Error("Gunakan XLSX sederhana.");
  let start = n(end + 16);
  const xml: Record<string, Document> = {};
  for (let j = 0; j < u(end + 10); j++) {
    const i = start;
    if (n(i) !== 0x02014b50) throw Error("Berkas rusak.");
    start += 46 + u(i + 28) + u(i + 30) + u(i + 32);
    const path = new TextDecoder().decode(
      bytes.slice(i + 46, i + 46 + u(i + 28)),
    );
    if (!["xl/sharedStrings.xml", "xl/worksheets/sheet1.xml"].includes(path))
      continue;
    const local = n(i + 42),
      off = local + 30 + u(local + 26) + u(local + 28);
    if (n(i + 24) > 2000000 || ![0, 8].includes(u(i + 10)))
      throw Error("Lembar terlalu besar atau format tidak didukung.");
    const blob = file.slice(off, off + n(i + 20));
    const reader = (
      u(i + 10) === 8
        ? blob.stream().pipeThrough(new DecompressionStream("deflate-raw"))
        : blob.stream()
    ).getReader();
    const dec = new TextDecoder();
    let str = "",
      size = 0;
    while (true) {
      const r = await reader.read();
      if (r.done) break;
      size += r.value.length;
      if (size > 2000000) {
        await reader.cancel();
        throw Error("Lembar melebihi 2 MB.");
      }
      str += dec.decode(r.value, { stream: true });
    }
    str += dec.decode();
    if (/<!DOCTYPE|<!ENTITY/i.test(str)) throw Error("XML tidak didukung");
    const doc = new DOMParser().parseFromString(str, "application/xml");
    if (doc.querySelector("parsererror"))
      throw Error("Format lembar tidak valid.");
    xml[path] = doc;
  }
  const ss = Array.from(
    xml["xl/sharedStrings.xml"]?.querySelectorAll("si") || [],
    (s) => s.textContent || "",
  );
  const sheet = xml["xl/worksheets/sheet1.xml"];
  if (!sheet) throw Error("Lembar sheet1 tidak ditemukan.");
  return Array.from(sheet.querySelectorAll("row"), (r) => {
    const row = ["", "", "", ""];
    r.querySelectorAll("c").forEach((c) => {
      const col = /^([A-D])\d+$/.exec(c.getAttribute("r") || "");
      if (!col) return;
      if (c.querySelector("f"))
        throw Error("Ganti rumus dengan nilai sebelum mengimpor.");
      const v = c.querySelector("v,is")?.textContent || "";
      row[col[1].charCodeAt(0) - 65] =
        c.getAttribute("t") === "s" ? ss[+v] || "" : v;
    });
    return row;
  });
}
export async function readGuests(file: File) {
  if (file.size > 2000000) throw Error("Ukuran maksimal 2 MB.");
  const matrix = /\.xlsx$/i.test(file.name)
    ? await workbook(file)
    : (await file.text())
        .replace(/^\uFEFF/, "")
        .split(/\r?\n/)
        .map((l) => {
          const sep = l.includes("\t") ? "\t" : l.includes(";") ? ";" : ",";
          const cells = [""];
          let quote = false;
          for (let i = 0; i < l.length; i++) {
            const c = l[i];
            if (c === '"') {
              if (quote && l[i + 1] === '"') {
                cells[cells.length - 1] += c;
                i++;
              } else quote = !quote;
            } else if (c === sep && !quote) cells.push("");
            else cells[cells.length - 1] += c;
          }
          if (quote || cells.length > 4)
            throw Error("Periksa pemisah kolom CSV.");
          return cells;
        });
  if (matrix[0]?.[0]?.trim().toLowerCase() !== "nama")
    throw Error("Baris pertama harus berisi Nama, Telepon, Grup, Jumlah.");
  const rows = matrix
    .slice(1)
    .filter((r) => r.some((v) => v.trim()))
    .map((r, i) => {
      const [name, phone = "", group_name = "", count = ""] = r.map((v) =>
          v.trim(),
        ),
        pax = Number(count || 1);
      if (
        !name ||
        name.length > 80 ||
        phone.length > 40 ||
        group_name.length > 80 ||
        !Number.isInteger(pax) ||
        pax < 1 ||
        pax > 10
      )
        throw Error("Periksa data ke-" + (i + 1) + ". Jumlah 1–10 orang.");
      return { name, phone, group_name, pax };
    });
  if (!rows.length || rows.length > 200)
    throw Error("Pilih 1–200 tamu per berkas.");
  return rows;
}
export function GuestTools({
  qr,
  id,
  data,
  reload,
}: {
  id: string;
  qr: boolean;
  data: any;
  reload: () => Promise<void>;
}) {
  const [rows, set] = useState<any[]>([]),
    [msg, note] = useState(""),
    [busy, lock] = useState(false),
    [g, edit] = useState<any>(null);
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const open = (e: any) => {
      edit(e.detail);
      note("");
      modal.current?.showModal();
    };
    window.addEventListener("ryne-edit", open);
    return () => window.removeEventListener("ryne-edit", open);
  }, []);
  async function act(body: any) {
    if (busy) return;
    lock(true);
    note("");
    try {
      await api("/api/invitations/" + id + "/manage", { body });
      if (body.action === "import") set([]);
      modal.current?.close();
      note("Perubahan tersimpan.");
      await reload();
    } catch (e: any) {
      note(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <div className="mt-5 grid gap-3">
      {!qr && !data.qr_active && (
        <p className="text-sm text-stone">
          {!data.qr_enabled
            ? "Paket ini tidak menyertakan tiket QR."
            : "Untuk membuka pemindaian, aktifkan tiket QR dan terbitkan ulang undangan yang masih aktif."}
        </p>
      )}
      <div className="grid gap-3">
        {!qr && (
          <details className="glass min-w-0 p-5">
            <summary className="cursor-pointer font-semibold">
              Impor Excel atau CSV
            </summary>
            <p className="my-3 text-sm">
              Gunakan lembar pertama dengan urutan Nama, Telepon, Grup, Jumlah.
              Simpan nomor sebagai teks. Maksimal 200 baris.
            </p>
            <a
              className="underline"
              download="tamu.csv"
              href="data:text/csv;charset=utf-8,Nama%2CTelepon%2CGrup%2CJumlah%0A"
            >
              Unduh format CSV
            </a>
            <input
              className="field mt-3"
              type="file"
              accept=".xlsx,.csv"
              disabled={busy}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                set([]);
                note("");
                if (f)
                  try {
                    set(await readGuests(f));
                  } catch (e: any) {
                    note(e.message);
                  }
              }}
            />
            {!!rows.length && (
              <>
                <ol className="my-3 max-h-52 overflow-auto">
                  {rows.map((r, i) => (
                    <li key={i}>
                      {r.name} · {r.phone} · {r.group_name} · {r.pax} orang
                    </li>
                  ))}
                </ol>
                <button
                  className="btn-primary"
                  disabled={busy}
                  onClick={() => act({ action: "import", rows })}
                >
                  Impor {rows.length} tamu
                </button>
              </>
            )}
          </details>
        )}
        {((qr && data.qr_enabled) ||
          (!data.qr_enabled && data.staff?.length > 0)) && (
          <details className="glass min-w-0 p-5">
            <summary className="cursor-pointer font-semibold">
              Petugas check-in · {data.staff?.length || 0}
            </summary>
            <p className="my-3 text-sm">
              Gunakan email akun RyneInvite. Petugas dapat mencari nama dan
              memeriksa tiket untuk acara ini dari menu Petugas.
            </p>
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                act({
                  action: "grant",
                  email: new FormData(e.currentTarget).get("email"),
                });
              }}
            >
              <input
                className="field"
                type="email"
                placeholder="Email petugas"
                name="email"
                required
              />
              <button disabled={busy} className="btn-ghost">
                Beri akses
              </button>
            </form>
            {data.staff?.map((s: any) => (
              <div className="my-2 break-all" key={s.id}>
                {s.email}{" "}
                <button
                  className="chip"
                  disabled={busy}
                  onClick={() =>
                    window.confirm("Cabut akses petugas ini?") &&
                    act({ action: "revoke", id: s.id })
                  }
                >
                  Cabut akses
                </button>
              </div>
            ))}
          </details>
        )}
      </div>
      <p role="status">{msg}</p>
      <dialog
        ref={modal}
        className="m-auto w-[min(90vw,420px)] rounded-3xl p-6"
      >
        {g && (
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              act(
                g.receipt
                  ? { action: "undo", id: g.id, receipt: g.receipt }
                  : {
                      action: "edit",
                      id: g.id,
                      name: g.name,
                      phone: g.phone,
                      group_name: g.group_name,
                      pax: +g.pax,
                    },
              );
            }}
          >
            <h2 className="font-display text-3xl">
              {g.receipt ? "Batalkan check-in?" : "Edit tamu"}
            </h2>
            {g.receipt ? (
              <p>
                Tiket {g.name} akan dapat dipindai kembali. Koreksi ini tercatat
                dalam audit.
              </p>
            ) : (
              ["name", "phone", "group_name", "pax"].map((k, i) => (
                <label key={k}>
                  {["Nama", "Telepon", "Grup", "Jumlah orang"][i]}
                  <input
                    className="field"
                    type={i === 3 ? "number" : "text"}
                    min={1}
                    max={10}
                    required={i === 0 || i === 3}
                    value={g[k] ?? ""}
                    onChange={(e) => edit({ ...g, [k]: e.target.value })}
                  />
                </label>
              ))
            )}
            <p role="alert">{msg}</p>
            <button disabled={busy} className="btn-primary">
              {g.receipt ? "Ya, batalkan check-in" : "Simpan"}
            </button>
            <button type="button" onClick={() => modal.current?.close()}>
              Kembali
            </button>
          </form>
        )}
      </dialog>
    </div>
  );
}
export function Assignments() {
  const [items, set] = useState<any[]>([]),
    [msg, note] = useState("Memuat penugasan…"),
    [id, pick] = useState("");
  useEffect(() => {
    api("/api/me/assignments")
      .then((r) => {
        set(r.items);
        note(
          r.items.length
            ? "Pilih acara di bawah untuk memindai tiket."
            : "Belum ada penugasan. Hubungi pemilik undangan.",
        );
      })
      .catch((e) => note(e.message));
  }, []);
  return (
    <div className="grid gap-4">
      <h2 className="font-display text-4xl">Meja penerima tamu</h2>
      <p>{msg}</p>
      {items.map((i) => (
        <button
          key={i.id}
          className={id === i.id ? "btn-primary" : "btn-ghost"}
          onClick={() => pick(i.id)}
        >
          {i.title}
        </button>
      ))}
      {id && (
        <Checkin
          key={id}
          title={items.find((i) => i.id === id)?.title}
          id={id}
          reload={async () => {}}
        />
      )}
    </div>
  );
}
