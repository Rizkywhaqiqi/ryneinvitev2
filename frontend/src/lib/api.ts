const BASE = (import.meta.env.REACT_APP_BACKEND_URL as string | undefined) || "";

function csrf(): string {
  const m = document.cookie.match(/(?:^|; )ri_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : "";
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(msg: string, status: number, code?: string) { super(msg); this.status = status; this.code = code; }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; raw?: Blob | ArrayBuffer; contentType?: string } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const method = opts.method || (opts.body !== undefined || opts.raw ? "POST" : "GET");
  if (method !== "GET") headers["x-csrf-token"] = csrf();
  let body: BodyInit | undefined;
  if (opts.raw) { body = opts.raw as BodyInit; headers["content-type"] = opts.contentType || "application/octet-stream"; }
  else if (opts.body !== undefined) { body = JSON.stringify(opts.body); headers["content-type"] = "application/json"; }
  let res: Response;
  try { res = await fetch(BASE + path, { method, headers, body, credentials: "include" }); }
  catch { throw new ApiError("Koneksi tidak tersedia. Periksa internet Anda lalu coba lagi.", 0); }
  const text = await res.text();
  let data: any = {};
  try { data = text ? JSON.parse(text) : {}; } catch { throw new ApiError("Server belum dapat memproses permintaan. Coba lagi nanti.",res.status); }
  if (!res.ok) throw new ApiError((typeof data?.error === "string" ? data.error : "") || `Permintaan gagal (${res.status})`, res.status, data.code);
  return data as T;
}

export const apiUrl = (p: string) => BASE + p;
export const rupiah = (n: number) => "Rp" + Math.round(n || 0).toLocaleString("id-ID");
export const dateID = (iso?: string | number | null) => (iso ? new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }) : "—");
export const CATEGORY_LABEL: Record<string, string> = { wedding: "Pernikahan", engagement: "Lamaran", birthday: "Ulang Tahun" };
export const PACKAGE_RANK: Record<string, number> = { essential: 1, alive: 2, story: 3 };

export type Pkg = { code: string; name: string; description: string; rank: number; normal_price: number; launch_price: number; price: number; discount: number; features_json: string[]; qr_enabled: number; guest_limit: number | null; gallery_limit: number | null; storage_mb: number | null; music_upload: number; active_days: number | null; qr_limit: number | null };
export type Promo = { name: string; quota: number; paid: number; reserved: number; remaining: number; active: boolean };
export type CatalogItem = { id: string; slug: string; name: string; description: string; category_code: string; collection: string; collection_name: string; collection_rank: number; style_tags: string[]; thumbnail_url: string; master_name: string; featured: number };

