import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { api, type CatalogItem, type Pkg, type Promo } from "./api";

export type User = {
  id: string;
  email: string;
  name: string;
  role: string;
  referral_code?: string;
  referred_by?: string | null;
  phone?: string | null;
  has_password?: boolean;
};
type Config = {
  packages: Pkg[];
  promotion: Promo;
  categories: { code: string; name: string }[];
};
type Ctx = {
  catalogError: boolean;
  user: User | null;
  loading: boolean;
  config: Config | null;
  catalog: CatalogItem[];
  refresh: () => Promise<void>;
  refreshConfig: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (
    email: string,
    password: string,
    name: string,
    referral?: string,
  ) => Promise<void>;
  logout: () => Promise<void>;
};
const AppCtx = createContext<Ctx>(null as unknown as Ctx);

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<Config | null>(null);
  const [catalogError, setCatalogError] = useState(false);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const refresh = useCallback(async () => {
    try {
      const r = await api<{ user: User | null }>("/api/auth/me");
      setUser(r.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);
  const refreshConfig = useCallback(async () => {
    try {
      const [c, k] = await Promise.all([
        api<Config>("/api/public/config"),
        api<{ items: CatalogItem[] }>("/api/public/catalog"),
      ]);
      setConfig(c);
      setCatalog(k.items);
      setCatalogError(false);
    } catch (e) {
      setCatalogError(true);
      throw e;
    }
  }, []);
  useEffect(() => {
    refresh();
    refreshConfig().catch(() => {});
  }, [refresh, refreshConfig]);
  const login = async (email: string, password: string) => {
    await api("/api/auth/login", { body: { email, password } });
    await refresh();
  };
  const register = async (
    email: string,
    password: string,
    name: string,
    referral?: string,
  ) => {
    await api("/api/auth/register", {
      body: { email, password, name, referral },
    });
    await refresh();
  };
  const logout = async () => {
    await api("/api/auth/logout", { method: "POST" });
    setUser(null);
  };
  return (
    <AppCtx.Provider
      value={{
        catalogError,
        user,
        loading,
        config,
        catalog,
        refresh,
        refreshConfig,
        login,
        register,
        logout,
      }}
    >
      {children}
    </AppCtx.Provider>
  );
}
export const useApp = () => useContext(AppCtx);
