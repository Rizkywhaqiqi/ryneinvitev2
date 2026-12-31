import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import "./index.css";
import { AppProvider } from "./lib/app";
import { RequireAuth, Shell } from "./components/Layout";
import Home from "./pages/Home";
import Catalog from "./pages/Catalog";
import TemplateDetail from "./pages/TemplateDetail";
import Pricing from "./pages/Pricing";
import Checkout from "./pages/Checkout";
import Auth from "./pages/Auth";
import Info from "./pages/Info";
import Dashboard from "./pages/Dashboard";
import Editor from "./pages/Editor";
import Guests from "./pages/Guests";
import PublicInvitation from "./pages/PublicInvitation";
import Admin from "./pages/Admin";
import Studio from "./pages/Studio";

const S = (el: React.ReactNode) => <Shell>{el}</Shell>;

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={S(<Home />)} />
          <Route path="/katalog" element={S(<Catalog />)} />
          <Route path="/template/:slug" element={S(<TemplateDetail />)} />
          <Route path="/harga" element={S(<Pricing />)} />
          <Route
            path="/checkout"
            element={S(
              <RequireAuth>
                <Checkout />
              </RequireAuth>,
            )}
          />
          <Route path="/masuk" element={S(<Auth mode="login" />)} />
          <Route path="/daftar" element={S(<Auth mode="register" />)} />
          {["tentang", "faq", "kontak", "syarat", "privasi", "referral"].map(
            (p) => (
              <Route key={p} path={`/${p}`} element={S(<Info page={p} />)} />
            ),
          )}
          <Route
            path="/dashboard/*"
            element={S(
              <RequireAuth>
                <Dashboard />
              </RequireAuth>,
            )}
          />
          <Route
            path="/editor/:id"
            element={
              <RequireAuth>
                <Editor />
              </RequireAuth>
            }
          />
          <Route
            path="/tamu/:id"
            element={S(
              <RequireAuth>
                <Guests />
              </RequireAuth>,
            )}
          />
          <Route path="/u/:slug" element={<PublicInvitation />} />
          <Route
            path="/admin/studio/:id"
            element={
              <RequireAuth admin>
                <Studio />
              </RequireAuth>
            }
          />
          <Route
            path="/admin/*"
            element={S(
              <RequireAuth admin>
                <Admin />
              </RequireAuth>,
            )}
          />
          <Route
            path="*"
            element={S(
              <div className="p-24 text-center">
                <h1 className="display text-6xl">Halaman tidak ditemukan</h1>
              </div>,
            )}
          />
        </Routes>
      </BrowserRouter>
    </AppProvider>
  </React.StrictMode>,
);
