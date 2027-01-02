(function () {
  "use strict";
  var boot = window.__RYNE__ || {};
  var parentOrigin = boot.parentOrigin || "*";
  var bridge = new URLSearchParams(window.location.search).get("bridge") || "";
  var channel = window.parent !== window && bridge ? new MessageChannel() : null;
  var listeners = { data: [], theme: [], guest: [], ready: [] };
  var pending = {};
  var seq = 0;
  var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Legacy masters use lowPower as a hard stop for all motion. CPU and
  // memory hints cannot tell us whether the visitor wants reduced motion.
  var lowPower = false;
  function installMotionPolicy() {
    var root = document.documentElement;
    var style = document.createElement("style");
    style.textContent =
      "html.ryne-hidden,html.ryne-hidden *,html.ryne-hidden *::before,html.ryne-hidden *::after{animation-play-state:paused!important}" +
      "@media(prefers-reduced-motion:reduce){html.ryne-reduced *,html.ryne-reduced *::before,html.ryne-reduced *::after{animation:none!important;transition:none!important}}";
    document.head.appendChild(style);
    function syncVisibility() {
      if (document.hidden) root.classList.add("ryne-hidden");
      else root.classList.remove("ryne-hidden");
    }
    document.addEventListener("visibilitychange", syncVisibility);
    syncVisibility();
  }
  var ACTIONS = ["schedule.open", "location.open", "gift.open", "gift.copy", "rsvp.submit", "wish.submit", "wishes.list", "guestpass.get"];

  function get(obj, path) {
    if (!path) return obj;
    var parts = String(path).split(".");
    for (var i = 0; i < parts.length; i++) {
      if (obj == null) return undefined;
      obj = obj[parts[i]];
    }
    return obj;
  }
  var MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
  var DAYS = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  function parseDate(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v || "");
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }
  function format(v, f) {
    if (v == null) return "";
    if (!f) return String(v);
    var d = parseDate(v);
    switch (f) {
      case "date-long": return d ? DAYS[d.getDay()] + ", " + d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear() : v;
      case "date": return d ? d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear() : v;
      case "date-dots": return d ? ("0" + d.getDate()).slice(-2) + " . " + ("0" + (d.getMonth() + 1)).slice(-2) + " . " + d.getFullYear() : v;
      case "day": return d ? DAYS[d.getDay()] : v;
      case "daynum": return d ? String(d.getDate()) : v;
      case "month": return d ? MONTHS[d.getMonth()] : v;
      case "year": return d ? String(d.getFullYear()) : v;
      case "upper": return String(v).toUpperCase();
      case "initial": return String(v).charAt(0).toUpperCase();
      default: return String(v);
    }
  }
  function present(v) {
    if (v == null || v === false || v === "") return false;
    if (Array.isArray(v)) return v.length > 0;
    return true;
  }
  function safeUrl(u) {
    u = String(u || "");
    return /^(https:\/\/|\/api\/|data:image\/)/.test(u) || /^[a-z0-9_\-\/\.]+$/i.test(u) ? u : "";
  }

  function bindScope(root, scope, data) {
    var resolve = function (p) { return p.charAt(0) === "." ? get(scope, p.slice(1)) : get(data, p); };
    root.querySelectorAll("[data-repeat]").forEach(function (el) {
      if (el.closest("[data-repeat-clone]")) return;
      var tpl = el.querySelector(":scope > template");
      if (!tpl) return;
      el.querySelectorAll(":scope > [data-repeat-clone]").forEach(function (c) { c.remove(); });
      var list = resolve(el.getAttribute("data-repeat")) || [];
      if(el.getAttribute("data-repeat")==="rundown"){
        list=data.sections && data.sections.rundown===false?[]:list.map(function(row){
          return Object.assign({},row,{time:[row.time,row.end].filter(Boolean).join(" – "),title:[row.event,row.title,row.description].filter(Boolean).join(" · ")});
        });
      }
      var limit = +el.getAttribute("data-limit") || 999;
      list.slice(0, limit).forEach(function (item, idx) {
        var frag = tpl.content.cloneNode(true);
        var wrap = document.createElement(el.getAttribute("data-repeat-tag") || "div");
        wrap.setAttribute("data-repeat-clone", "");
        wrap.className = el.getAttribute("data-repeat-class") || "";
        wrap.style.setProperty("--i", idx);
        wrap.appendChild(frag);
        bindScope(wrap, item, data);
        el.appendChild(wrap);
      });
    });
    var q = function (sel) {
      var out = [];
      if (root.matches && root.matches(sel)) out.push(root);
      root.querySelectorAll(sel).forEach(function (e) { if (root.hasAttribute && root.hasAttribute("data-repeat-clone") ? true : !e.closest("[data-repeat-clone]")) out.push(e); });
      return out;
    };
    q("[data-bind]").forEach(function (el) {
      var v = resolve(el.getAttribute("data-bind"));
      var txt = format(v, el.getAttribute("data-format"));
      el.textContent = present(v) ? txt : (el.getAttribute("data-fallback") || "");
    });
    q("[data-bind-src]").forEach(function (el) {
      var v = safeUrl(resolve(el.getAttribute("data-bind-src")));
      if (!v) return;
      if (el.tagName === "IMG" || el.tagName === "AUDIO" || el.tagName === "SOURCE") el.setAttribute("src", v);
      else el.style.backgroundImage = 'url("' + v.replace(/"/g, "") + '")';
    });
    q("[data-if]").forEach(function (el) {
      var p = el.getAttribute("data-if");
      var neg = p.charAt(0) === "!";
      var v = present(resolve(neg ? p.slice(1) : p));
      el.hidden = neg ? v : !v;
    });
    q('form[data-ryne-form="rsvp"] [name="pax"]').forEach(function(el){
      var max=Math.max(1,Math.min(20,Number((data.rsvp||{}).max_pax)||5));
      if(el.tagName==='SELECT'){
        var prior=el.value;el.textContent='';
        for(var i=1;i<=max;i++)el.add(new Option(String(i),String(i)));
        if(Number(prior)>0 && Number(prior)<=max)el.value=prior;
      } else el.max=String(max);
    });
    q("[data-section]").forEach(function (el) {
      var key = el.getAttribute("data-section");
      var sections = data.sections || {};
      el.hidden = sections[key] === false || (el.hasAttribute('data-if') && el.hidden);
      if (key === 'gift' && !el.querySelector('[data-bind="gift.address"]')) {
        var address = data.gift && data.gift.address;
        var node = el.querySelector('[data-postal]');
        if (!node && address) {
          node = document.createElement('p'); node.setAttribute('data-postal','');
          node.style.whiteSpace='pre-line'; el.appendChild(node);
        }
        if(node) node.textContent=address ? 'Alamat pengiriman hadiah\n'+address : '';
        if(address && sections.gift!==false) el.hidden=false;
      }
    });
  }

  function applyTheme(theme, assets) {
    theme = theme || {};
    var root = document.documentElement;
    var colors = theme.colors || {};
    Object.keys(colors).forEach(function (k) { if (/^#[0-9a-f]{3,8}$/i.test(colors[k])) root.style.setProperty("--ryne-" + k, colors[k]); });
    var fonts = theme.fonts || {};
    Object.keys(fonts).forEach(function (k) {
      var f = String(fonts[k] || "").replace(/[^a-zA-Z0-9 ]/g, "");
      if (!f) return;
      root.style.setProperty("--ryne-font-" + k, '"' + f + '"');
      var id = "ryne-font-" + k;
      var link = document.getElementById(id) || document.createElement("link");
      link.id = id; link.rel = "stylesheet";
      link.href = "https://fonts.googleapis.com/css2?family=" + f.replace(/ /g, "+") + (k === "body" ? ":wght@400;500;600" : "") + "&display=swap";
      if (!link.parentNode) document.head.appendChild(link);
    });
    var typo = theme.typography || {};
    if (typo.scale) root.style.setProperty("--ryne-text-scale", Math.min(1.4, Math.max(0.8, +typo.scale)));
    var slots = theme.slots || {};
    var defaults = {};
    ((assets && assets.slots) || []).forEach(function (s) { defaults[s.id] = s; });
    document.querySelectorAll("[data-ryne-slot]").forEach(function (el) {
      var id = el.getAttribute("data-ryne-slot");
      var o = slots[id] || {};
      var img = el.tagName === "IMG" ? el : el.querySelector("img");
      if (o.src && safeUrl(o.src)) { if (img) img.src = o.src; else el.style.backgroundImage = 'url("' + o.src + '")'; }
      el.hidden = o.hidden === true;
      var set = function (prop, val, unit) { if (val !== undefined && val !== null && val !== "") el.style.setProperty(prop, val + (unit || "")); else el.style.removeProperty(prop); };
      set("--slot-x", o.x, "%"); set("--slot-y", o.y, "%"); set("--slot-w", o.w, "%"); set("--slot-h", o.h, "%");
      set("--slot-r", o.rotation, "deg"); set("--slot-o", o.opacity); set("--slot-z", o.z);
      if (img) { img.style.objectFit = o.fit || ""; img.style.objectPosition = o.crop || ""; }
    });
    var hs = theme.hotspots || {};
    document.querySelectorAll("[data-ryne-hotspot]").forEach(function (el) {
      var h = hs[el.getAttribute("data-ryne-hotspot")];
      if (!h) return;
      ["x", "y", "w", "h"].forEach(function (k) { if (h[k] != null) el.style.setProperty("--hs-" + k, h[k] + "%"); });
    });
  }

  function emit(type, payload) { (listeners[type] || []).forEach(function (cb) { try { cb(payload); } catch (e) { console.error(e); } }); }

  // Compatibility enhancement for Serat masters already published in R2.
  // A single static decorative photo behind the invitation content; no scroll handlers.
  var seratBg = null;
  function applyCustomerBackground(data) {
    if (boot.master !== "serat" && boot.background_photo !== true) return;
    var photo = get(data, "background.photo");
    var valid = typeof photo === "string" && /^\/api\/pub\/media\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+(?:\?pt=[a-zA-Z0-9_.:%~-]+)?$/.test(photo);
    // Opt-in masters control the placement, z-index, opacity and glass effect in CSS.
    var slots = document.querySelectorAll("img[data-ryne-background-photo]");
    if (slots.length) {
      slots.forEach(function (img) {
        if (valid) { if (img.getAttribute("src") !== photo) img.setAttribute("src", photo); }
        else { img.removeAttribute("src"); }
        img.hidden = !valid;
      });
      return;
    }
    // Backwards compatibility: already-approved Serat has no explicit slot.
    if (boot.master !== "serat") return;
    var main = document.querySelector("main#main");
    if (!main) return;
    if (!valid) {
      if (seratBg) { seratBg.remove(); seratBg = null; }
      main.classList.remove("ryne-serat-glass");
      return;
    }
    if (!seratBg) {
      var style = document.getElementById("ryne-serat-glass-css");
      if (!style) {
        style = document.createElement("style");
        style.id = "ryne-serat-glass-css";
        style.textContent = "#ryne-serat-background{position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden;background:var(--ryne-paper,#f3ede4)}" +
          "#ryne-serat-background img{position:absolute;inset:-8px;width:calc(100% + 16px);height:calc(100% + 16px);max-width:none;object-fit:cover;opacity:.29;filter:blur(3px)}" +
          "#ryne-serat-background::after{content:'';position:absolute;inset:0;background:linear-gradient(145deg,rgba(255,255,255,.38),rgba(255,255,255,0) 45%,rgba(255,255,255,.24))}" +
          "main.ryne-serat-glass{position:relative;z-index:1}" +
          ".ryne-lowpower #ryne-serat-background img{filter:none}";
        document.head.appendChild(style);
      }
      seratBg = document.createElement("div");
      seratBg.id = "ryne-serat-background";
      seratBg.setAttribute("aria-hidden", "true");
      var image = document.createElement("img");
      image.alt = "";
      image.decoding = "async";
      seratBg.appendChild(image);
      main.before(seratBg);
    }
    main.classList.add("ryne-serat-glass");
    var img = seratBg.firstElementChild;
    if (img.getAttribute("src") !== photo) img.setAttribute("src", photo);
  }

  var Ryne = {
    version: "1.0.0",
    mode: boot.mode || "demo",
    data: boot.data || {},
    theme: boot.theme || {},
    assets: boot.assets || {},
    reducedMotion: !!reduced,
    lowPower: !!lowPower,
    get: function (p) { return get(Ryne.data, p); },
    format: format,
    on: function (type, cb) { if (listeners[type]) listeners[type].push(cb); },
    ready: function (cb) { if (Ryne._ready) cb(Ryne.data); else listeners.ready.push(cb); },
    bind: function (root) { bindScope(root || document, Ryne.data, Ryne.data); },
    action: function (name, payload) {
      if (ACTIONS.indexOf(name) < 0) return Promise.reject(new Error("Aksi tidak diizinkan: " + name));
      if (!channel) return Promise.reject(new Error("Tidak ada aplikasi induk"));
      var id = "a" + (++seq);
      return new Promise(function (resolve, reject) {
        pending[id] = { resolve: resolve, reject: reject };
        channel.port1.postMessage({ ns: "ryne", v: 1, type: "action", id: id, name: name, payload: payload || {} });
        setTimeout(function () { if (pending[id]) { pending[id].reject(new Error("Waktu habis")); delete pending[id]; } }, 15000);
      });
    },
    countdown: function (dateStr, timeStr) {
      var d = parseDate(dateStr);
      if (!d) return null;
      var t = /^(\d{2}):(\d{2})/.exec(timeStr || "00:00");
      if (t) d.setHours(+t[1], +t[2]);
      var diff = Math.max(0, d.getTime() - Date.now());
      return { days: Math.floor(diff / 864e5), hours: Math.floor(diff / 36e5) % 24, minutes: Math.floor(diff / 6e4) % 60, seconds: Math.floor(diff / 1e3) % 60, done: diff === 0 };
    }
  };

  if (channel) channel.port1.onmessage = function (ev) {
    var m = ev.data;
    if (!m || m.ns !== "ryne" || m.v !== 1) return;
    if (m.type === "result" && pending[m.id]) {
      if (m.ok) pending[m.id].resolve(m.data); else pending[m.id].reject(new Error(m.error || "Gagal"));
      delete pending[m.id];
    } else if (m.type === "data" && m.data && typeof m.data === "object") {
      var g = Ryne.data.guest;
      Ryne.data = m.data; if (g && !m.data.guest) Ryne.data.guest = g;
      Ryne.bind(); applyCustomerBackground(Ryne.data); emit("data", Ryne.data);
    } else if (m.type === "theme" && m.theme && typeof m.theme === "object") {
      Ryne.theme = m.theme; applyTheme(Ryne.theme, Ryne.assets); emit("theme", Ryne.theme);
    } else if (m.type === "guest") {
      Ryne.data.guest = m.guest && typeof m.guest.name === "string" ? { name: m.guest.name.slice(0, 80), pax: m.guest.pax | 0 } : null;
      Ryne.bind(); emit("guest", Ryne.data.guest);
    } else if (m.type === "highlight") {
      document.querySelectorAll("[data-ryne-slot]").forEach(function (el) {
        el.style.outline = el.getAttribute("data-ryne-slot") === m.slot ? "2px dashed #ff5a36" : "";
      });
    }
  };

  // The parent owns the only ticket UI. Legacy buttons must never display a pass code.
  const ticketStyle = document.createElement("style");
  ticketStyle.textContent = '[data-section="guestpass"],#pass[data-if="guestpass.enabled"]{display:none!important}';
  document.head.appendChild(ticketStyle);
  window.Ryne = Ryne;
  document.addEventListener("DOMContentLoaded", function () {
    if (Ryne.reducedMotion) document.documentElement.classList.add("ryne-reduced");
    installMotionPolicy();
    // Remove the decorative stock-photo interlude from existing Serat master ZIPs only.
    if (boot.master === "serat") document.querySelectorAll('figure.interlude[data-ryne-slot="interlude-art"]').forEach(function (el) { el.remove(); });
    applyTheme(Ryne.theme, Ryne.assets);
    Ryne.bind();
    applyCustomerBackground(Ryne.data);
    Ryne._ready = true;
    if (channel) window.parent.postMessage({ ns: "ryne", v: 1, type: "loaded", bridge: bridge }, parentOrigin, [channel.port2]);
    emit("ready", Ryne.data);
  });
})();
