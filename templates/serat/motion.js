(function () {
  "use strict";
  var R = window.Ryne, Kit = window.RyneKit;
  var opened = false;

  function names() { document.querySelectorAll(".cover-names").forEach(Kit.splitLetters); }

  function parallax() {
    if (R.reducedMotion || R.lowPower) return;
    var items = Array.prototype.slice.call(document.querySelectorAll("[data-depth]"));
    if (!items.length) return;
    var ticking = false;
    function frame() {
      var vh = window.innerHeight;
      items.forEach(function (el) {
        var r = el.parentElement.getBoundingClientRect();
        if (r.bottom < 0 || r.top > vh) return;
        var p = (r.top + r.height / 2 - vh / 2) / vh;
        el.style.transform = "translate3d(0," + (p * parseFloat(el.getAttribute("data-depth")) * -100) + "%,0)";
      });
      ticking = false;
    }
    window.addEventListener("scroll", function () { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }, { passive: true });
    frame();
  }

  function swatches() { document.querySelectorAll(".swatch").forEach(function (s) { if (/^#[0-9a-f]{3,8}$/i.test(s.textContent)) s.style.background = s.textContent; }); }

  R.ready(function () {
    Kit.init();
    names();
    swatches();
    R.on("data", swatches);
    document.body.classList.add("locked");
    requestAnimationFrame(function () { document.documentElement.classList.add("is-ready"); });
    var music = Kit.music(document.getElementById("music"));
    document.getElementById("open").addEventListener("click", function () {
      if (opened) return;
      opened = true;
      document.getElementById("cover").classList.add("is-open");
      document.body.classList.remove("locked");
      document.getElementById("main").setAttribute("aria-hidden", "false");
      music.play();
      Kit.reveal();
      parallax();
    });
    if (R.mode === "preview") { R.on("data", function () { names(); }); }
  });
})();
