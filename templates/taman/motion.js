(function () {
  "use strict";
  var R = window.Ryne, Kit = window.RyneKit;
  var opened = false;

  function swatches() { document.querySelectorAll(".swatch").forEach(function (s) { if (/^#[0-9a-f]{3,8}$/i.test(s.textContent)) s.style.background = s.textContent; }); }

  function petals() {
    var cv = document.getElementById("petals");
    if (!cv || R.reducedMotion) return;
    var ctx = cv.getContext("2d");
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var color = getComputedStyle(document.documentElement).getPropertyValue("--ryne-accent").trim() || "#7d8f69";
    var count = R.lowPower ? 10 : 22;
    var list = [];
    function size() { cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; }
    size(); addEventListener("resize", size);
    for (var i = 0; i < count; i++) list.push({ x: Math.random(), y: Math.random(), r: 3 + Math.random() * 5, s: .2 + Math.random() * .5, a: Math.random() * 6.28, w: .5 + Math.random() });
    var visible = true;
    document.addEventListener("visibilitychange", function () { visible = !document.hidden; if (visible) requestAnimationFrame(draw); });
    function draw(t) {
      if (!visible) return;
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.fillStyle = color; ctx.globalAlpha = .45;
      list.forEach(function (p) {
        p.y += p.s / 600; p.a += .01 * p.w;
        if (p.y > 1.05) { p.y = -.05; p.x = Math.random(); }
        var x = (p.x + Math.sin(p.a) * .03) * cv.width, y = p.y * cv.height;
        ctx.save(); ctx.translate(x, y); ctx.rotate(p.a);
        ctx.beginPath(); ctx.ellipse(0, 0, p.r * dpr, p.r * .55 * dpr, 0, 0, 6.28); ctx.fill(); ctx.restore();
      });
      requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
  }

  function scrollDepth() {
    if (R.reducedMotion) return;
    var root = document.body, ticking = false, timer;
    addEventListener("scroll", function () {
      if (ticking) return; ticking = true;
      root.classList.add("scrolling"); clearTimeout(timer); timer = setTimeout(function () { root.classList.remove("scrolling"); }, 180);
      requestAnimationFrame(function () {
        var y = scrollY, p = Math.min(1, y / Math.max(1, document.body.scrollHeight - innerHeight));
        root.style.setProperty("--scroll-garland", (-y * 0.08) + "px");
        root.style.setProperty("--scroll-corner", (Math.sin(p * 6.28) * 30) + "px");
        root.style.setProperty("--scroll-x", (Math.sin(p * 12.5) * 18) + "px");
        ticking = false;
      });
    }, { passive: true });
  }

  function open(music) {
    if (opened) return;
    opened = true;
    document.getElementById("cover").classList.add("is-open");
    document.body.classList.add("opened");
    document.body.classList.remove("locked");
    music.play();
    setTimeout(function () { Kit.reveal(); }, 900);
    scrollDepth();
  }

  R.ready(function () {
    Kit.init(); swatches(); petals();
    R.on("data", swatches);
    var music = Kit.music(document.getElementById("music"));
    document.getElementById("open").addEventListener("click", function () { open(music); });
    document.querySelectorAll("[data-ryne-hotspot='open-seal']").forEach(function (h) { h.addEventListener("click", function () { open(music); }); });
  });
})();
