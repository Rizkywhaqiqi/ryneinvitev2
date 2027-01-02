import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  Mail,
  Music2,
  Settings2,
  Users,
  ReceiptText,
  Handshake,
  LifeBuoy,
  ShieldCheck,
  PanelsTopLeft,
  TicketCheck,
  Plus,
  Gift,
  UserRound,
  ArrowUpRight,
  LogOut,
  Menu,
  X,
  ChevronRight,
  type LucideIcon,
} from "lucide-react";
import { useApp } from "../lib/app";
import { Logo } from "./Layout";

type MenuItem = [string, string, LucideIcon];
const customer: [string, MenuItem[]][] = [
  [
    "Undangan",
    [
      ["", "Undangan Saya", LayoutDashboard],
      ["buat", "Buat Undangan", Plus],
      ["petugas", "Petugas check-in", TicketCheck],
    ],
  ],
  [
    "Akun & layanan",
    [
      ["riwayat", "Riwayat Pembelian", ReceiptText],
      ["referral", "Referral", Gift],
      ["akun", "Pengaturan Akun", UserRound],
      ["bantuan", "Bantuan", LifeBuoy],
    ],
  ],
];
const adminMenu: [string, MenuItem[]][] = [
  [
    "Operasional",
    [
      ["", "Ringkasan", LayoutDashboard],
      ["pengguna", "Pelanggan", Users],
      ["undangan", "Undangan", Mail],
      ["pesanan", "Pesanan", ReceiptText],
      ["mitra", "Penjualan & mitra", Handshake],
    ],
  ],
  [
    "Produk",
    [
      ["template", "Template & Tema", PanelsTopLeft],
      ["musik", "Pustaka musik", Music2],
      ["konfigurasi", "Paket & Kategori", Settings2],
    ],
  ],
  [
    "Layanan",
    [
      ["bantuan", "Bantuan", LifeBuoy],
      ["email", "Email", Mail],
      ["audit", "Audit", ShieldCheck],
    ],
  ],
];
export default function Workspace({
  admin = false,
  children,
}: {
  admin?: boolean;
  children: ReactNode;
}) {
  const { user, logout } = useApp();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const base = admin ? "/admin" : "/dashboard";
  const groups = admin ? adminMenu : customer;
  const module = groups
    .flatMap(([, items]) => items)
    .find(([path]) => pathname === base + (path ? "/" + path : ""));
  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  return (
    <div className="min-h-screen bg-[#f7f3ef] lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      {open && (
        <button
          className="lg:hidden fixed inset-0 z-40 bg-ink/40"
          onClick={() => setOpen(false)}
          aria-label="Tutup navigasi"
        />
      )}
      <aside
        id="workspace-nav"
        className={
          (open ? "flex" : "hidden lg:flex") +
          " fixed inset-y-0 left-0 z-50 w-[min(82vw,248px)] lg:w-[248px] lg:sticky lg:top-0 lg:h-screen bg-[#532035] text-white flex-col overflow-y-auto p-4"
        }
      >
        <div className="flex items-center justify-between pb-6 px-1">
          <Logo />
          <button
            className="lg:hidden p-1"
            onClick={() => setOpen(false)}
            aria-label="Tutup menu"
          >
            <X size={20} />
          </button>
        </div>
        <nav
          aria-label={admin ? "Modul admin" : "Navigasi dasbor"}
          className="flex-1 space-y-6"
        >
          {groups.map(([group, items]) => (
            <div key={group}>
              <p className="px-3 mb-2 text-[10px] uppercase tracking-widest text-white/65 font-semibold">
                {group}
              </p>
              <div className="grid gap-1">
                {items.map(([to, label, Icon]) => (
                  <NavLink
                    key={to}
                    end
                    to={base + (to ? "/" + to : "")}
                    data-testid={
                      (admin ? "admin-tab-" : "dash-tab-") +
                      (to || (admin ? "ringkasan" : "undangan"))
                    }
                    onClick={() => setOpen(false)}
                    className={({ isActive }) =>
                      "flex items-center gap-3 rounded-xl px-3 py-3 text-[13px] " +
                      (isActive
                        ? "bg-[#f2e3cc] text-[#532035] font-semibold"
                        : "text-white/85 hover:bg-white/10")
                    }
                  >
                    <Icon size={17} className="shrink-0" />
                    <span>{label}</span>
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <div className="mt-6 border-t border-white/15 pt-3 space-y-1">
          {(admin || user?.role === "superadmin") && (
            <Link
              to={admin ? "/dashboard" : "/admin"}
              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm hover:bg-white/10"
            >
              <ArrowUpRight size={17} />
              {admin ? "Dasbor pelanggan" : "Panel admin"}
            </Link>
          )}
          <Link
            to="/"
            className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm hover:bg-white/10"
          >
            <ArrowUpRight size={17} />
            Situs RyneInvite
          </Link>
          <button
            disabled={busy}
            data-testid="logout-btn"
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm hover:bg-white/10 text-left"
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await logout();
                navigate("/");
              } catch (e: any) {
                setError(e.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <LogOut size={17} />
            {busy ? "Keluar…" : "Keluar"}
          </button>
          {error && (
            <p role="alert" className="text-xs text-white/90">
              {error}
            </p>
          )}
        </div>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 px-4 sm:px-7 py-3 border-b border-ink/10 bg-[#fffdfb]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              className="lg:hidden p-2 rounded-lg border border-ink/10"
              aria-label="Buka menu"
              aria-controls="workspace-nav"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              <Menu size={20} />
            </button>
            <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
              <span className="hidden sm:inline text-stone">
                {admin ? "Admin" : "Dasbor"}
              </span>
              <ChevronRight size={14} className="hidden sm:block text-stone" />
              <span className="font-semibold truncate">
                {module?.[1] || "RyneInvite"}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to={admin ? "/admin" : "/dashboard/akun"}
              className="flex items-center gap-2 min-w-0"
            >
              <div className="w-9 h-9 shrink-0 rounded-full grid place-items-center bg-mist text-ember font-semibold">
                {(user?.name || "R").slice(0, 1).toUpperCase()}
              </div>
              <div className="hidden sm:block min-w-0">
                <p className="text-sm font-semibold truncate max-w-[160px]">
                  {user?.name}
                </p>
                <p className="text-xs text-stone">
                  {admin ? "Superadmin" : "Pelanggan"}
                </p>
              </div>
            </Link>
          </div>
        </header>
        <div className="px-4 sm:px-7 py-7 lg:py-9 max-w-[1500px] mx-auto">
          <div className="mb-7">
            <h1 className="text-2xl sm:text-3xl font-semibold text-ink tracking-tight break-words">
              {pathname === base
                ? admin
                  ? "Ringkasan operasional"
                  : "Halo, " + (user?.name || "")
                : module?.[1] || "Dasbor"}
            </h1>
            {pathname === base && (
              <p className="text-sm text-stone mt-2">
                {admin
                  ? "Pantau penjualan, pelanggan, dan layanan RyneInvite."
                  : "Kelola undangan dan persiapan acaramu di sini."}
              </p>
            )}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
