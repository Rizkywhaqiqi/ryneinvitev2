import { Link, NavLink, Navigate, useLocation } from "react-router-dom";
import { useEffect, useState, type ReactNode } from "react";
import { Menu, X } from "lucide-react";
import { useApp } from "../lib/app";

const links = [
  ["/", "Beranda"],
  ["/katalog", "Katalog"],
  ["/harga", "Paket Harga"],
  ["/tentang", "Tentang"],
  ["/faq", "FAQ"],
  ["/kontak", "Bantuan"],
];
export function Logo() {
  return (
    <Link
      to="/"
      data-testid="nav-logo"
      className="inline-flex shrink-0 items-center gap-2.5 text-inherit"
    >
      <span className="grid place-items-center rounded-full border border-mist/50 bg-white/10 w-10 h-10 shrink-0 text-mist font-display text-2xl italic">
        R
      </span>
      <span className="grid gap-0.5 whitespace-nowrap">
        <strong className="font-display text-[22px] sm:text-[25px] leading-none tracking-tight">
          RyneInvite
        </strong>
        <span className="text-[8px] tracking-[.20em] text-mist uppercase">
          Digital Atelier
        </span>
      </span>
    </Link>
  );
}
export function Nav() {
  const { user } = useApp(),
    { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [pathname]);
  const menu = [...links, ...(user ? [["/dashboard/riwayat", "Pesanan"]] : [])];
  return (
    <header
      className="mast"
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <div className="wrap flex items-center justify-between gap-3 h-[74px]">
        <Logo />
        <nav
          id="main-nav"
          aria-label="Menu utama"
          className={
            (open ? "grid " : "hidden ") +
            "absolute inset-x-0 top-full bg-ember p-4 shadow-xl xl:shadow-none xl:static xl:p-0 xl:flex xl:items-center xl:gap-1"
          }
        >
          {menu.map(([to, label]) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              onClick={() => setOpen(false)}
            >
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="flex gap-1 items-center">
          <Link
            className="btn bg-mist text-ember hover:bg-porcelain px-3 sm:px-5"
            to={user ? "/dashboard" : "/masuk"}
            data-testid={user ? "nav-dashboard-btn" : "nav-login-btn"}
          >
            {user ? "Dasbor" : "Masuk"}
          </Link>
          <button
            className="xl:hidden p-2.5"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-controls="main-nav"
            aria-label="Menu"
            data-testid="nav-mobile-toggle"
          >
            {open ? <X /> : <Menu />}
          </button>
        </div>
      </div>
    </header>
  );
}
export function Footer() {
  return (
    <footer className="mt-20 bg-ember text-porcelain px-6 py-12 lg:px-[8vw]">
      <div className="grid gap-10  md:grid-cols-[2fr_1fr_1fr_1fr]">
        <div>
          <Logo />
          <p className="mt-4 max-w-xs text-sm text-porcelain/90">
            Undangan digital premium untuk pernikahan, lamaran, dan ulang tahun.
            Dikelola oleh PT Ryneproject Creative Labs.
          </p>
        </div>
        {[
          [
            "Produk",
            [
              ["/katalog", "Katalog"],
              ["/harga", "Harga & Paket"],
              ["/tentang", "Tentang RyneInvite"],
              ["/referral", "Program Referral"],
            ],
          ],
          [
            "Bantuan",
            [
              ["/faq", "FAQ"],
              ["/kontak", "Kontak & Dukungan"],
            ],
          ],
          [
            "Legal",
            [
              ["/syarat", "Syarat Layanan"],
              ["/privasi", "Kebijakan Privasi"],
            ],
          ],
        ].map(([h, items]) => (
          <div key={h as string}>
            <p className="eyebrow text-mist mb-4">{h as string}</p>
            <ul className="grid gap-2 text-sm">
              {(items as string[][]).map(([to, l]) => (
                <li key={to}>
                  <Link className="hover:underline" to={to}>
                    {l}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="mt-12 text-xs text-mist">
        © {new Date().getFullYear()} PT Ryneproject Creative Labs. Seluruh hak
        cipta template dilindungi.
      </p>
    </footer>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const work = /^\/(dashboard|admin|tamu|checkout)(\/|$)/.test(pathname);
  const { catalogError, refreshConfig, user } = useApp();
  const workspace =
    !!user &&
    (/^\/dashboard(\/|$)/.test(pathname) ||
      (user.role === "superadmin" && /^\/admin(\/|$)/.test(pathname)));
  if (workspace) return <>{children}</>;
  return (
    <>
      <Nav />
      <main className={work ? "work pb-12" : "min-h-[70vh]"}>
        {catalogError && (
          <div role="alert" className="text-center py-3">
            Katalog belum dapat dimuat.{" "}
            <button
              className="underline"
              onClick={() => refreshConfig().catch(() => {})}
            >
              Coba lagi
            </button>
          </div>
        )}
        {children}
      </main>
      {!work && <Footer />}
    </>
  );
}

export function RequireAuth({
  children,
  admin,
}: {
  children: ReactNode;
  admin?: boolean;
}) {
  const { user, loading } = useApp();
  const loc = useLocation();
  if (loading)
    return <div className="p-20 text-center text-stone">Memuat…</div>;
  if (!user)
    return (
      <Navigate
        replace
        to={`/masuk?next=${encodeURIComponent(loc.pathname + loc.search)}`}
      />
    );
  if (admin && user.role !== "superadmin")
    return (
      <div className="p-20 text-center" data-testid="access-denied">
        Akses ditolak.
      </div>
    );
  return <>{children}</>;
}
