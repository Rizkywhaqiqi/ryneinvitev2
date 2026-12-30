(function () {
  "use strict";
  var R = window.Ryne, Kit = window.RyneKit;
  var at = 0, busy = false, scenes = [];

  function swatches() { document.querySelectorAll(".swatch").forEach(function (s) { if (/^#[0-9a-f]{3,8}$/i.test(s.textContent)) s.style.background = s.textContent; }); }

  function collect() {
    scenes = Array.prototype.slice.call(document.querySelectorAll(".scene")).filter(function (s) { return !s.hidden; });
    var dots = document.getElementById("dots");
    dots.textContent = "";
    scenes.forEach(function (s, i) {
      var b = document.createElement("button");
      b.type = "button"; b.setAttribute("aria-label", "Scene " + (i + 1));
      b.addEventListener("click", function () { go(i); });
      dots.appendChild(b);
    });
    paint();
  }

  function paint() {
    scenes.forEach(function (s, i) { s.classList.toggle("is-active", i === at); s.classList.toggle("is-past", i < at); });
    document.body.setAttribute("data-at", String(Math.min(at, 3)));
    Array.prototype.forEach.call(document.getElementById("dots").children, function (d, i) { d.classList.toggle("on", i === at); });
    document.getElementById("prev").disabled = at === 0;
    document.getElementById("next").disabled = at >= scenes.length - 1;
  }

  function go(i) {
    if (busy || i === at || i < 0 || i >= scenes.length) return;
    busy = true;
    document.body.classList.add("moving");
    at = i; paint();
    var sheet = scenes[at].querySelector(".sheet"); if (sheet) sheet.scrollTop = 0;
    setTimeout(function () { document.body.classList.remove("moving"); }, 900);
    setTimeout(function () { busy = false; }, R.reducedMotion ? 50 : 1300);
  }

  function stars() {
    var cv = document.getElementById("stars");
    if (!cv) return;
    var ctx = cv.getContext("2d"), dpr = Math.min(devicePixelRatio || 1, 2), pts = [];
    function size() { cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; }
    size(); addEventListener("resize", size);
    for (var i = 0; i < (R.lowPower ? 60 : 140); i++) pts.push({ x: Math.random(), y: Math.random() * .7, r: Math.random() * 1.3 + .2, p: Math.random() * 6.28 });
    function draw(t) {
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.fillStyle = "#fff";
      pts.forEach(function (s) { ctx.globalAlpha = .35 + .65 * Math.abs(Math.sin(s.p + t / 1400)); ctx.beginPath(); ctx.arc(s.x * cv.width, s.y * cv.height, s.r * dpr, 0, 6.28); ctx.fill(); });
      if (!R.reducedMotion && !document.hidden) requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) requestAnimationFrame(draw); });
  }

  function input() {
    var sx = 0, sy = 0;
    addEventListener("touchstart", function (e) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    addEventListener("touchend", function (e) {
      var dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4 && at > 0) go(at + (dx < 0 ? 1 : -1));
    }, { passive: true });
    addEventListener("keydown", function (e) { if (e.key === "ArrowRight") go(at + 1); if (e.key === "ArrowLeft") go(at - 1); if (e.key === "Escape") closeSchedule(); });
    document.getElementById("next").addEventListener("click", function () { go(at + 1); });
    document.getElementById("prev").addEventListener("click", function () { go(at - 1); });
  }

  function closeSchedule() { document.getElementById("schedule").hidden = true; }

  R.ready(function () {
    Kit.init(); swatches(); stars(); collect(); input();
    var music = Kit.music(document.getElementById("music"));
    document.querySelector("[data-ryne-hotspot='gate-door']").addEventListener("click", function () { music.play(); go(1); });
    document.querySelector("[data-ryne-hotspot='lantern']").addEventListener("click", function () { if ((R.data.rundown || []).length) document.getElementById("schedule").hidden = false; else go(2); });
    document.getElementById("schedule-close").addEventListener("click", closeSchedule);
    R.on("data", function () { swatches(); var cur = scenes[at]; collect(); var idx = scenes.indexOf(cur); at = idx < 0 ? 0 : idx; paint(); });
  });
})();
