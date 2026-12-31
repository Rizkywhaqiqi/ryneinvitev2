import { Link, NavLink, Navigate, useLocation } from "react-router-dom";
import { useState, type ReactNode } from "react";
import { Menu, X } from "lucide-react";
import { useApp } from "../lib/app";

const links = [["/katalog", "Katalog"], ["/harga", "Harga"], ["/referral", "Referral"], ["/faq", "FAQ"]];

export function Logo() {
  return <Link to="/" data-testid="nav-logo" className="font-display text-[26px] leading-none tracking-tight">Ryne<span className="italic text-ember">Invite</span></Link>;
}

export function Nav() {
  const { user } = useApp();
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-3 z-40 px-3 sm:px-6">
      <nav className="glass mx-auto flex max-w-6xl items-center justify-between rounded-full px-5 py-3">
        <Logo />
        <div className="hidden items-center gap-7 md:flex">
          {links.map(([to, l]) => <NavLink key={to} to={to} data-testid={`nav-${l.toLowerCase()}`} className={({ isActive }) => `text-sm transition-colors hover:text-ember ${isActive ? "text-ember" : ""}`}>{l}</NavLink>)}
        </div>
        <div className="hidden items-center gap-2 md:flex">
          {user ? <Link to={user.role === "superadmin" ? "/admin" : "/dashboard"} className="btn-primary py-2.5" data-testid="nav-dashboard-btn">{user.role === "superadmin" ? "Superadmin" : "Dasbor"}</Link>
            : <><Link to="/masuk" className="btn py-2.5 hover:text-ember" data-testid="nav-login-btn">Masuk</Link><Link to="/katalog" className="btn-primary py-2.5" data-testid="nav-cta-btn">Pilih Template</Link></>}
        </div>
        <button className="md:hidden" onClick={() => setOpen(!open)} aria-label="Menu" aria-expanded={open} data-testid="nav-mobile-toggle">{open ? <X size={22} /> : <Menu size={22} />}</button>
      </nav>
      {open && (
        <div className="glass mx-auto mt-2 grid max-w-6xl gap-1 p-4 md:hidden" data-testid="nav-mobile-menu">
          {links.map(([to, l]) => <Link key={to} to={to} onClick={() => setOpen(false)} className="rounded-2xl px-4 py-3 hover:bg-white/60">{l}</Link>)}
          <Link to={user ? (user.role === "superadmin" ? "/admin" : "/dashboard") : "/masuk"} onClick={() => setOpen(false)} className="btn-primary mt-2">{user ? "Dasbor" : "Masuk"}</Link>
        </div>
      )}
    </header>
  );
}

export function Footer() {
  return (
    <footer className="mx-auto mt-32 max-w-6xl px-6 pb-12">
      <div className="grid gap-10 border-t border-ink/10 pt-12 md:grid-cols-[2fr_1fr_1fr_1fr]">
        <div><Logo /><p className="mt-4 max-w-xs text-sm text-stone">Undangan digital premium untuk pernikahan, lamaran, dan ulang tahun. Dikelola oleh PT Ryneproject Creative Labs.</p></div>
        {[["Produk", [["/katalog", "Katalog"], ["/harga", "Harga & Paket"], ["/referral", "Program Referral"]]], ["Bantuan", [["/faq", "FAQ"], ["/kontak", "Kontak & Dukungan"]]], ["Legal", [["/syarat", "Syarat Layanan"], ["/privasi", "Kebijakan Privasi"]]]].map(([h, items]) => (
          <div key={h as string}><p className="eyebrow mb-4">{h as string}</p><ul className="grid gap-2 text-sm">{(items as string[][]).map(([to, l]) => <li key={to}><Link className="hover:text-ember" to={to}>{l}</Link></li>)}</ul></div>
        ))}
      </div>
      <p className="mt-12 text-xs text-stone">© {new Date().getFullYear()} PT Ryneproject Creative Labs. Seluruh hak cipta template dilindungi.</p>
    </footer>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  return <><Nav /><main className="min-h-[70vh]">{children}</main><Footer /></>;
}

export function RequireAuth({ children, admin }: { children: ReactNode; admin?: boolean }) {
  const { user, loading, sessionError, refresh } = useApp();
  const loc = useLocation();
  if (loading) return <div className="p-20 text-center text-stone">Memuat…</div>;
  if (sessionError) return <div className="mx-auto max-w-md p-8"><div className="glass p-6"><p role="alert">{sessionError}</p><button className="btn-ghost mt-4" onClick={refresh}>Coba lagi</button></div></div>;
  if (!user) return <Navigate replace to={`/masuk?next=${encodeURIComponent(loc.pathname + loc.search)}`} />;
  if (admin && user.role !== "superadmin") return <div className="p-20 text-center" data-testid="access-denied">Akses ditolak.</div>;
  return <>{children}</>;
}


