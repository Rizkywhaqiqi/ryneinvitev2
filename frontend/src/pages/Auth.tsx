import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useApp } from "../lib/app";
import { api, apiUrl } from "../lib/api";

const googleErrors: Record<string, string> = {
  unavailable: "Login Google belum dikonfigurasi.",
  invalid: "Sesi login Google tidak valid atau sudah kedaluwarsa. Coba lagi.",
  cancelled: "Login Google dibatalkan.",
  blocked: "Akun ini dinonaktifkan.",
  existing: "Email ini sudah memiliki akun. Masuk dengan kata sandi atau hubungi dukungan untuk pengaitan akun yang aman.",
  failed: "Login Google belum berhasil. Silakan coba lagi.",
};

function safeNext(raw: string | null): string {
  const p = raw || "/dashboard";
  const path = p.split("?")[0];
  return p.length <= 1024 && !p.includes("\\") && !/[\u0000-\u001f\u007f]/.test(p) &&
    ["/dashboard", "/checkout", "/editor", "/tamu", "/admin"].some(base => path === base || path.startsWith(base + "/")) ? p : "/dashboard";
}

export default function Auth({ mode }: { mode: "login" | "register" }) {
  const { login, register } = useApp();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const [f, setF] = useState({ name: "", email: "", password: "", referral: sp.get("ref") || localStorage.getItem("ri_ref") || "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [google, setGoogle] = useState(false);
  const [password, setPassword] = useState<boolean | null>(null);
  const next = safeNext(sp.get("next"));
  const googleError = googleErrors[sp.get("google_error") || ""];
  useEffect(() => {
    api<{ google: boolean; password?: boolean }>("/api/auth/providers").then(r => { setGoogle(r.google); setPassword(r.password !== false); }).catch(() => { setGoogle(false); setPassword(false); setErr("Metode masuk tidak dapat dimuat. Muat ulang halaman."); });
  }, []);
  const googleLogin = () => {
    const q = new URLSearchParams({ next });
    const referral = f.referral.trim();
    if (referral) q.set("ref", referral);
    window.location.assign(apiUrl("/api/auth/google/start?" + q.toString()));
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr("");
    try {
      if (mode === "login") await login(f.email, f.password); else await register(f.email, f.password, f.name, f.referral || undefined);
      nav(next);
    } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  };
  const on = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="mx-auto max-w-md px-6 pt-16">
      <h1 className="display text-5xl sm:text-7xl">{mode === "login" ? "Masuk" : "Daftar"}</h1>
      <form onSubmit={submit} className="glass mt-8 grid gap-4 p-5 sm:p-8" data-testid={`${mode}-form`}>
        {password === null && <p role="status" className="text-sm text-stone">Memuat metode masuk…</p>}
        {password && <>{mode === "register" && <label><span className="label">Nama</span><input className="field" required value={f.name} maxLength={80} autoComplete="name" onChange={on("name")} data-testid="auth-name" /></label>}
        <label><span className="label">Email</span><input className="field" type="email" required value={f.email} onChange={on("email")} data-testid="auth-email" autoComplete="email" /></label>
        <label><span className="label">Kata sandi</span><input className="field" type="password" required minLength={mode === "register" ? 8 : undefined} maxLength={128} value={f.password} onChange={on("password")} data-testid="auth-password" autoComplete={mode === "login" ? "current-password" : "new-password"} /></label>
        {mode === "register" && <label><span className="label">Kode referral (opsional)</span><input className="field" value={f.referral} onChange={on("referral")} data-testid="auth-referral" /></label>}
        </>}
        {googleError && <p role="alert" className="text-sm text-ember">{googleError}</p>}
        {err && <p className="text-sm text-ember" data-testid="auth-error">{err}</p>}
        {password && <button className="btn-primary" disabled={busy} data-testid="auth-submit">{busy ? "Memproses…" : mode === "login" ? "Masuk" : "Buat Akun"}</button>}
        {google && <>{password && <div className="flex items-center gap-3 text-xs text-stone"><span className="h-px flex-1 bg-ink/10" />atau<span className="h-px flex-1 bg-ink/10" /></div>}
          <button type="button" className="btn-ghost flex items-center justify-center gap-3" onClick={googleLogin} disabled={busy} data-testid="auth-google">
            <span aria-hidden="true" className="font-bold text-lg">G</span> Lanjutkan dengan Google
          </button></>}
        {password === false && !google && <p className="text-sm text-stone">Pendaftaran belum dibuka. Silakan kembali ke katalog.</p>}
        {password === false && google && <p className="text-sm text-stone">Masuk atau buat akun dengan Google untuk menggunakan email yang terverifikasi.</p>}
        {password && <p className="text-center text-sm text-stone">{mode === "login" ? <>Belum punya akun? <Link className="text-ink underline" to={`/daftar?next=${encodeURIComponent(next)}`}>Daftar</Link></> : <>Sudah punya akun? <Link className="text-ink underline" to={`/masuk?next=${encodeURIComponent(next)}`}>Masuk</Link></>}</p>}
      </form>
    </div>
  );
}

