"""Visual-layout smoke test using a synthetic photo and the real Serat CSS.
Run after installing playwright + chromium: python tests/test_background_browser.py
"""
import base64
import json
import pathlib
import re
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
SDK = (ROOT / "worker/src/sdk.js").read_text()
SERAT = (ROOT / "templates/serat/index.html").read_text()
CSS = (ROOT / "templates/serat/style.css").read_text()
assert 'data-ryne-slot="interlude-art"' not in SERAT
LEGACY_INTERLUDE = '<figure class="interlude" data-ryne-slot="interlude-art"><img alt="" loading="lazy"></figure>'
SERAT = re.sub(r'<script[^>]*src="[^"]+"[^>]*></script>', '', SERAT)
SERAT = SERAT.replace('<link rel="stylesheet" href="style.css">', '<style>' + CSS + '</style>')
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1k0AAAAASUVORK5CYII=")
PHOTO = "/api/pub/media/test/photo.png?pt=inv:test.123.abcd"
CUSTOM = '<html><head><style>img[hidden]{display:none!important} .bg{position:absolute;inset:0;opacity:.3;pointer-events:none}</style></head><body><img class="bg" data-ryne-background-photo alt="" hidden><main><button>RSVP</button></main></body></html>'

with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True)
    for width in (390, 1280):
        page = browser.new_page(viewport={"width": width, "height": 850}, reduced_motion="reduce")
        def route_handler(route):
            url = route.request.url
            if "/api/pub/media/" in url:
                route.fulfill(content_type="image/png", body=PNG)
                return
            if not url.startswith("https://fixture.test/"):
                route.abort()
                return
            case = url.rsplit("/", 1)[-1]
            master = "serat" if case in ("plain", "photo", "legacy") else "other"
            data = {"background": {"photo": "" if case == "plain" else PHOTO}}
            payload = {"master": master, "background_photo": case == "custom", "data": data}
            base = SERAT if master == "serat" else CUSTOM
            if case in ("legacy", "unopted"):
                base = base.replace("</main>", LEGACY_INTERLUDE + "</main>", 1)
            html = base.replace("<head>", "<head><script>window.__RYNE__=" + json.dumps(payload) + ";</script><script>" + SDK + "</script>", 1)
            route.fulfill(content_type="text/html", body=html)
        page.route("**/*", route_handler)
        page.goto("https://fixture.test/plain")
        assert page.locator("#ryne-serat-background").count() == 0
        page.goto("https://fixture.test/legacy")
        assert page.locator('[data-ryne-slot="interlude-art"]').count() == 0
        assert page.locator("section.gallery").count() == 1
        assert page.locator("section.cover").count() == 1
        page.goto("https://fixture.test/photo")
        layer = page.locator("#ryne-serat-background")
        assert layer.count() == 1
        assert layer.evaluate("(el) => getComputedStyle(el).pointerEvents") == "none"
        assert page.locator("main#main").evaluate("(el) => getComputedStyle(el).zIndex") == "1"
        image = layer.locator("img")
        assert image.get_attribute("src") == PHOTO
        image.evaluate("(img) => img.decode()")
        assert layer.evaluate("(el) => el.getBoundingClientRect().width <= innerWidth + 1"), "background overflow"
        page.goto("https://fixture.test/custom")
        assert page.locator("img[data-ryne-background-photo]").get_attribute("src") == PHOTO
        assert page.locator("#ryne-serat-background").count() == 0
        page.get_by_role("button", name="RSVP").click()
        page.goto("https://fixture.test/unopted")
        assert page.locator('[data-ryne-slot="interlude-art"]').count() == 1
        assert page.locator("img[data-ryne-background-photo]").is_hidden()
        assert page.locator("img[data-ryne-background-photo]").get_attribute("src") is None
        print(f"PASS {width}px plain/photo/custom/unopted and pointer behavior")
        page.close()
    browser.close()
