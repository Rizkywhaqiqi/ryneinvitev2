import { useEffect, useMemo, useRef, useState } from "react";
import { api, apiUrl } from "../lib/api";

function allowedMap(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password || u.port)
      return false;
    const h = u.hostname;
    if (
      [
        "maps.google.com",
        "maps.google.co.id",
        "maps.app.goo.gl",
        "waze.com",
        "www.waze.com",
      ].includes(h)
    )
      return true;
    if (h === "goo.gl") return u.pathname.startsWith("/maps/");
    return (
      [
        "google.com",
        "www.google.com",
        "google.co.id",
        "www.google.co.id",
      ].includes(h) &&
      (u.pathname === "/maps" || u.pathname.startsWith("/maps/"))
    );
  } catch {
    return false;
  }
}

type Props = {
  width?: number;
  src: string;
  title: string;
  className?: string;
  live?: {
    slug: string;
    guestToken?: string;
    onTicket?: (ticket: {
      pass: string;
      guest: { name: string; pax: number };
      title: string;
      checked_at?: string;
    }) => void;
    openTicket?: () => void;
  };
  data?: unknown;
  theme?: unknown;
  highlight?: string;
  testId?: string;
};

export default function InvitationFrame({
  width,
  src,
  title,
  className,
  live,
  data,
  theme,
  highlight,
  testId,
}: Props) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);
  const port = useRef<MessagePort | null>(null);
  const bridge = useMemo(
    () =>
      Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join(""),
    [src],
  );
  const frameSrc = useMemo(() => {
    const url = new URL(apiUrl(src), location.origin);
    url.searchParams.set("bridge", bridge);
    return url.href;
  }, [src, bridge]);
  const latest = useRef({ data, live });
  latest.current = { data, live };

  const post = (msg: object) =>
    port.current?.postMessage({ ns: "ryne", v: 1, ...msg });

  useEffect(() => {
    setLoaded(false);
    const onMsg = (ev: MessageEvent) => {
      if (
        !ref.current ||
        ev.source !== ref.current.contentWindow ||
        ev.origin !== "null"
      )
        return;
      const m = ev.data;
      if (
        !m ||
        m.ns !== "ryne" ||
        m.v !== 1 ||
        m.type !== "loaded" ||
        m.bridge !== bridge ||
        !ev.ports[0]
      )
        return;
      port.current?.close();
      const channel = ev.ports[0];
      port.current = channel;
      channel.onmessage = (e) => {
        void onAction(e, channel);
      };
      setLoaded(true);
    };
    const onAction = async (ev: MessageEvent, channel: MessagePort) => {
      if (port.current !== channel) return;
      const m = ev.data;
      if (
        !m ||
        m.ns !== "ryne" ||
        m.v !== 1 ||
        m.type !== "action" ||
        typeof m.id !== "string" ||
        m.id.length > 64
      )
        return;
      const reply = (ok: boolean, payload?: unknown, error?: string) => {
        if (port.current === channel)
          channel.postMessage({
            ns: "ryne",
            v: 1,
            type: "result",
            id: m.id,
            ok,
            data: payload,
            error,
          });
      };
      const p = (
        m.payload && typeof m.payload === "object" ? m.payload : {}
      ) as Record<string, any>;
      const { live: lv, data: d } = latest.current;
      try {
        switch (m.name) {
          case "location.open": {
            const events = (d as any)?.events || [];
            const url = String(
              events[p.event | 0]?.venue?.map_url || p.url || "",
            );
            if (!allowedMap(url))
              return reply(
                false,
                null,
                "Tautan lokasi belum diatur atau tidak didukung",
              );
            window.open(url, "_blank", "noopener,noreferrer");
            return reply(true);
          }
          case "gift.copy":
            await navigator.clipboard.writeText(
              String(p.text || "").slice(0, 64),
            );
            return reply(true);
          case "rsvp.submit":
          case "wish.submit": {
            if (!lv)
              return reply(
                false,
                null,
                "Mode pratinjau: formulir aktif setelah undangan dipublikasikan.",
              );
            const path = m.name === "rsvp.submit" ? "rsvp" : "wishes";
            const body =
              path === "rsvp"
                ? {
                    name: String(p.name || "").slice(0, 80),
                    attendance: p.attendance,
                    pax: p.pax,
                    guest_token: lv.guestToken,
                  }
                : {
                    name: String(p.name || "").slice(0, 80),
                    message: String(p.message || "").slice(0, 500),
                    guest_token: lv.guestToken,
                  };
            await api(`/api/public/inv/${lv.slug}/${path}`, { body });
            return reply(true);
          }
          case "wishes.list": {
            if (!lv) return reply(true, { items: [] });
            return reply(true, await api(`/api/public/inv/${lv.slug}/wishes`));
          }
          case "schedule.open":
          case "gift.open":
            return reply(true);
          case "guestpass.get":
            if (lv?.openTicket) {
              lv.openTicket();
              return reply(true, { handled: true });
            }
            return reply(
              false,
              null,
              "Gunakan tombol tiket di halaman undangan jika tersedia.",
            );
          default:
            return reply(false, null, "Aksi tidak dikenal");
        }
      } catch (e: any) {
        reply(false, null, e?.message || "Gagal");
      }
    };
    window.addEventListener("message", onMsg);
    return () => {
      window.removeEventListener("message", onMsg);
      port.current?.close();
      port.current = null;
    };
  }, [bridge]);

  useEffect(() => {
    if (loaded && data) post({ type: "data", data });
  }, [loaded, data]);
  useEffect(() => {
    if (loaded && theme) post({ type: "theme", theme });
  }, [loaded, theme]);
  useEffect(() => {
    if (loaded) post({ type: "highlight", slot: highlight || "" });
  }, [loaded, highlight]);
  useEffect(() => {
    if (!loaded || !live?.guestToken) return;
    const currentPort = port.current;
    api<{
      pass?: string;
      title: string;
      checked_at?: string;
      guest: { name: string; pax: number } | null;
    }>(
      `/api/public/inv/${live.slug}/guest?to=${encodeURIComponent(live.guestToken)}`,
    )
      .then((r) => {
        if (r.guest && currentPort === port.current) {
          post({ type: "guest", guest: r.guest });
          if (r.pass) live.onTicket?.({ ...r, pass: r.pass, guest: r.guest });
        }
      })
      .catch(() => {});
  }, [loaded, live?.slug, live?.guestToken]);

  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ scale: 1, height: 800 });
  useEffect(() => {
    if (!width || !box.current) return;
    const ro = new ResizeObserver(([{ contentRect }]) => {
      if (!contentRect.width || !contentRect.height) return;
      const scale = Math.min(1, contentRect.width / width);
      setSize({ scale, height: Math.ceil(contentRect.height / scale) });
    });
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [width]);
  // Transforms do not shrink the layout box. Reserve only the visible area.
  return (
    <div
      ref={box}
      style={
        width
          ? {
              position: "relative",
              width: "100%",
              maxWidth: width,
              aspectRatio: width + " / " + (width === 768 ? 1024 : 800),
              maxHeight: "min(74dvh,810px,100%)",
              overflow: "hidden",
              margin: "auto",
            }
          : { display: "contents" }
      }
    >
      <iframe
        style={
          width
            ? {
                position: "absolute",
                top: 0,
                left: 0,
                width,
                maxWidth: "none",
                height: size.height,
                transformOrigin: "top left",
                transform: "scale(" + size.scale + ")",
              }
            : undefined
        }
        ref={ref}
        data-testid={testId || "invitation-frame"}
        title={title}
        src={frameSrc}
        className={className}
        sandbox="allow-scripts"
        allow="autoplay; clipboard-write"
        referrerPolicy="no-referrer"
        loading="lazy"
      />
    </div>
  );
}
