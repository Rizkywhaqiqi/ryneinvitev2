import { useEffect, useRef, useState } from "react";
import { api, apiUrl } from "../lib/api.ts";

const MAPS = /^https:\/\/((www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl\/maps|(www\.)?waze\.com)/;

type Props = {
  src: string; title: string; className?: string;
  live?: { slug: string; guestToken?: string };
  data?: unknown; theme?: unknown; highlight?: string; testId?: string;
};

export default function InvitationFrame({ src, title, className, live, data, theme, highlight, testId }: Props) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);
  const latest = useRef({ data, live });
  latest.current = { data, live };

  const post = (msg: object) => ref.current?.contentWindow?.postMessage({ ns: "ryne", v: 1, ...msg }, "*");

  useEffect(() => {
    const onMsg = async (ev: MessageEvent) => {
      if (!ref.current || ev.source !== ref.current.contentWindow || ev.origin !== "null") return;
      const m = ev.data;
      if (!m || m.ns !== "ryne" || m.v !== 1) return;
      if (m.type === "loaded") { setLoaded(true); return; }
      if (m.type !== "action" || typeof m.id !== "string") return;
      const reply = (ok: boolean, payload?: unknown, error?: string) => post({ type: "result", id: m.id, ok, data: payload, error });
      const p = (m.payload && typeof m.payload === "object" ? m.payload : {}) as Record<string, any>;
      const { live: lv, data: d } = latest.current;
      try {
        switch (m.name) {
          case "location.open": {
            const events = ((d as any)?.events) || [];
            const url = String(events[p.event | 0]?.venue?.map_url || p.url || "");
            if (!MAPS.test(url)) return reply(false, null, "Tautan lokasi belum diatur atau tidak didukung");
            window.open(url, "_blank", "noopener,noreferrer");
            return reply(true);
          }
          case "gift.copy":
            await navigator.clipboard.writeText(String(p.text || "").slice(0, 64));
            return reply(true);
          case "rsvp.submit":
          case "wish.submit": {
            if (!lv) return reply(false, null, "Mode pratinjau: formulir aktif setelah undangan dipublikasikan.");
            const path = m.name === "rsvp.submit" ? "rsvp" : "wishes";
            await api(`/api/public/inv/${lv.slug}/${path}`, { body: { ...p, guest_token: lv.guestToken } });
            return reply(true);
          }
          case "wishes.list": {
            if (!lv) return reply(true, { items: [] });
            return reply(true, await api(`/api/public/inv/${lv.slug}/wishes`));
          }
          case "schedule.open": case "gift.open": return reply(true);
          case "guestpass.get": return reply(false, null, "QR Guest Pass belum tersedia.");
          default: return reply(false, null, "Aksi tidak dikenal");
        }
      } catch (e: any) { reply(false, null, e?.message || "Gagal"); }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  useEffect(() => { if (loaded && data) post({ type: "data", data }); }, [loaded, data]);
  useEffect(() => { if (loaded && theme) post({ type: "theme", theme }); }, [loaded, theme]);
  useEffect(() => { if (loaded) post({ type: "highlight", slot: highlight || "" }); }, [loaded, highlight]);
  useEffect(() => {
    if (!loaded || !live?.guestToken) return;
    api<{ guest: { name: string; pax: number } | null }>(`/api/public/inv/${live.slug}/guest?to=${encodeURIComponent(live.guestToken)}`)
      .then((r) => r.guest && post({ type: "guest", guest: r.guest })).catch(() => {});
  }, [loaded, live?.slug, live?.guestToken]);
  useEffect(() => setLoaded(false), [src]);

  return (
    <iframe ref={ref} data-testid={testId || "invitation-frame"} title={title} src={apiUrl(src)} className={className}
      sandbox="allow-scripts" allow="autoplay; clipboard-write" referrerPolicy="no-referrer" loading="lazy" />
  );
}
