import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useApp } from "../lib/app";

export default function Auth({ mode }: { mode: "login" | "register" }) {
  const { login, register } = useApp();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const [f, setF] = useState({ name: "", email: "", password: "", referral: sp.get("ref") || localStorage.getItem("ri_ref") || "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const next = sp.get("next") || "/dashboard";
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
      <h1 className="display text-7xl">{mode === "login" ? "Masuk" : "Daftar"}</h1>
      <form onSubmit={submit} className="glass mt-10 grid gap-4 p-8" data-testid={`${mode}-form`}>
        {mode === "register" && <label><span className="label">Nama</span><input className="field" required value={f.name} onChange={on("name")} data-testid="auth-name" /></label>}
        <label><span className="label">Email</span><input className="field" type="email" required value={f.email} onChange={on("email")} data-testid="auth-email" autoComplete="email" /></label>
        <label><span className="label">Kata sandi</span><input className="field" type="password" required minLength={8} value={f.password} onChange={on("password")} data-testid="auth-password" autoComplete={mode === "login" ? "current-password" : "new-password"} /></label>
        {mode === "register" && <label><span className="label">Kode referral (opsional)</span><input className="field" value={f.referral} onChange={on("referral")} data-testid="auth-referral" /></label>}
        {err && <p className="text-sm text-ember" data-testid="auth-error">{err}</p>}
        <button className="btn-primary" disabled={busy} data-testid="auth-submit">{mode === "login" ? "Masuk" : "Buat Akun"}</button>
        <p className="text-center text-sm text-stone">{mode === "login" ? <>Belum punya akun? <Link className="text-ink underline" to={`/daftar?next=${encodeURIComponent(next)}`}>Daftar</Link></> : <>Sudah punya akun? <Link className="text-ink underline" to={`/masuk?next=${encodeURIComponent(next)}`}>Masuk</Link></>}</p>
      </form>
    </div>
  );
}
