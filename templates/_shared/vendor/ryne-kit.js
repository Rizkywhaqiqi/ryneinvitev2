(function () {
  "use strict";
  var R = window.Ryne;
  var Kit = {};

  Kit.reveal = function (root, opts) {
    opts = opts || {};
    var els = (root || document).querySelectorAll(opts.selector || "[data-reveal]");
    if (R.reducedMotion || !("IntersectionObserver" in window)) { els.forEach(function (e) { e.classList.add("is-in"); }); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add("is-in"); if (!opts.repeat) io.unobserve(en.target); } else if (opts.repeat) en.target.classList.remove("is-in"); });
    }, { threshold: opts.threshold || 0.18, root: opts.root || null });
    els.forEach(function (e) { io.observe(e); });
  };

  Kit.splitLetters = function (el) {
    var text = el.textContent;
    el.textContent = "";
    el.setAttribute("aria-label", text);
    var i = 0;
    text.split(" ").forEach(function (word, wi) {
      if (wi) el.appendChild(document.createTextNode(" "));
      var w = document.createElement("span");
      w.className = "word";
      w.style.whiteSpace = "nowrap";
      w.style.display = "inline-block";
      Array.from(word).forEach(function (ch) {
        var s = document.createElement("span");
        s.className = "ch";
        s.setAttribute("aria-hidden", "true");
        s.style.setProperty("--ci", i++);
        s.textContent = ch;
        w.appendChild(s);
      });
      el.appendChild(w);
    });
  };

  Kit.countdown = function () {
    var ev = (R.data.events || [])[0];
    var els = document.querySelectorAll("[data-countdown]");
    if (!ev || !els.length) return;
    var tick = function () {
      var c = R.countdown(ev.date, ev.start);
      if (!c) return;
      els.forEach(function (el) { var k = el.getAttribute("data-countdown"); el.textContent = String(c[k]).padStart(2, "0"); });
    };
    tick();
    clearInterval(Kit._cd);
    Kit._cd = setInterval(tick, 1000);
  };

  Kit.toast = function (msg) {
    var t = document.querySelector(".ryne-toast") || document.createElement("div");
    t.className = "ryne-toast";
    t.textContent = msg;
    t.setAttribute("role", "status");
    if (!t.parentNode) document.body.appendChild(t);
    t.classList.add("show");
    clearTimeout(Kit._tt);
    Kit._tt = setTimeout(function () { t.classList.remove("show"); }, 2600);
  };

  function renderWishes(items) {
    document.querySelectorAll("[data-ryne-wishes]").forEach(function (list) {
      list.textContent = "";
      if (!items.length) { var e = document.createElement("p"); e.className = "wish-empty"; e.textContent = "Jadilah yang pertama mengirim ucapan."; list.appendChild(e); return; }
      items.forEach(function (w) {
        var card = document.createElement("article"); card.className = "wish";
        var n = document.createElement("strong"); n.textContent = w.name;
        var m = document.createElement("p"); m.textContent = w.message;
        card.appendChild(n); card.appendChild(m); list.appendChild(card);
      });
    });
  }
  Kit.loadWishes = function () {
    if (!document.querySelector("[data-ryne-wishes]")) return;
    if (R.mode !== "live") { renderWishes([{ name: "Tamu Undangan", message: "Selamat dan semoga bahagia selalu. Ucapan tamu akan tampil di sini." }]); return; }
    R.action("wishes.list").then(function (r) { renderWishes((r && r.items) || []); }).catch(function () {});
  };

  function prefillName(form) {
    var g = R.data.guest;
    var input = form.querySelector("[name=name]");
    if (g && g.name && input && !input.value) input.value = g.name;
  }

  Kit.forms = function () {
    document.querySelectorAll("form[data-ryne-form]").forEach(function (form) {
      if (form._bound) return; form._bound = true;
      prefillName(form);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var kind = form.getAttribute("data-ryne-form");
        var fd = new FormData(form);
        var payload = {}; fd.forEach(function (v, k) { payload[k] = String(v).slice(0, 500); });
        if (payload.pax) payload.pax = parseInt(payload.pax, 10) || 1;
        var btn = form.querySelector("button[type=submit]");
        if (btn) btn.disabled = true;
        R.action(kind === "rsvp" ? "rsvp.submit" : "wish.submit", payload).then(function () {
          Kit.toast(kind === "rsvp" ? "Terima kasih, konfirmasi kehadiran tersimpan." : "Terima kasih atas ucapan dan doanya.");
          if (kind === "wish") { form.reset(); prefillName(form); Kit.loadWishes(); }
        }).catch(function (err) { Kit.toast(err.message || "Gagal mengirim. Coba lagi."); }).then(function () { if (btn) btn.disabled = false; });
      });
    });
  };

  Kit.actions = function () {
    document.addEventListener("click", function (e) {
      var el = e.target.closest("[data-ryne-action]");
      if (!el) return;
      e.preventDefault();
      var name = el.getAttribute("data-ryne-action");
      var payload = {};
      if (el.hasAttribute("data-event")) { payload.event = parseInt(el.getAttribute("data-event"), 10) || 0; var ev = (R.data.events || [])[payload.event]; payload.url = ev && ev.venue && ev.venue.map_url || ""; }
      if (el.hasAttribute("data-copy")) payload.text = el.getAttribute("data-copy");
      R.action(name, payload).then(function () { if (name === "gift.copy") Kit.toast("Disalin ke papan klip"); }).catch(function (err) { Kit.toast(err.message); });
    });
    document.querySelectorAll("[data-repeat='events']").forEach(function (box) {
      box.querySelectorAll("[data-repeat-clone]").forEach(function (c, i) { c.querySelectorAll("[data-ryne-action]").forEach(function (b) { b.setAttribute("data-event", i); }); });
    });
    document.querySelectorAll("[data-repeat='gift.accounts'] [data-repeat-clone]").forEach(function (c, i) {
      var acc = (R.data.gift && R.data.gift.accounts || [])[i];
      var b = c.querySelector("[data-ryne-action='gift.copy']");
      if (b && acc) b.setAttribute("data-copy", acc.number || "");
    });
  };

  Kit.music = function (btn) {
    var src = R.data.music && R.data.music.src;
    if (!btn) return { play: function () {} };
    if (!src) { btn.hidden = true; return { play: function () {} }; }
    var audio = new Audio(src); audio.loop = true;
    var set = function (on) { btn.classList.toggle("is-playing", on); btn.setAttribute("aria-pressed", on ? "true" : "false"); };
    btn.hidden = false;
    btn.addEventListener("click", function () { if (audio.paused) { audio.play().then(function () { set(true); }).catch(function () {}); } else { audio.pause(); set(false); } });
    return { play: function () { audio.play().then(function () { set(true); }).catch(function () {}); } };
  };

  Kit.refresh = function () { Kit.forms(); Kit.actions.rebind && Kit.actions.rebind(); Kit.countdown(); };

  Kit.init = function () {
    Kit.forms(); Kit.actions(); Kit.countdown(); Kit.loadWishes();
    Kit.actions = Object.assign(Kit.actions, { rebind: function () {
      document.querySelectorAll("[data-repeat='events'] [data-repeat-clone]").forEach(function (c, i) { c.querySelectorAll("[data-ryne-action]").forEach(function (b) { b.setAttribute("data-event", i); }); });
      document.querySelectorAll("[data-repeat='gift.accounts'] [data-repeat-clone]").forEach(function (c, i) { var acc = (R.data.gift && R.data.gift.accounts || [])[i]; var b = c.querySelector("[data-ryne-action='gift.copy']"); if (b && acc) b.setAttribute("data-copy", acc.number || ""); });
    } });
    R.on("data", function () { Kit.forms(); Kit.actions.rebind(); Kit.countdown(); Kit.reveal(); });
    R.on("guest", function () { document.querySelectorAll("form[data-ryne-form]").forEach(prefillName); });
  };

  window.RyneKit = Kit;
})();
