"""Builds master template ZIPs and theme asset packs from the repository templates directory."""
import io, json, os, shutil, zipfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = str(Path(__file__).resolve().parents[1])
SRC = f"{ROOT}/_src/out"
DIST = f"{ROOT}/dist"
CATS = {"wedding": ("wed", "pernikahan"), "engagement": ("eng", "lamaran"), "birthday": ("bday", "ulang-tahun")}


def slot(id, file, scene, purpose, role, w, h, transparent, z=1, depth=0, fit="contain", **extra):
    d = {"id": id, "file": file, "scene": scene, "purpose": purpose, "role": role, "width": w, "height": h,
         "aspect": f"{w}:{h}", "transparent": transparent, "x": None, "y": None, "w": None, "h": None,
         "anchor": "center", "origin": "50% 50%", "rotation": 0, "opacity": 1, "z": z, "depth": depth,
         "fit": fit, "crop": "50% 50%", "replaceable": True}
    d.update(extra)
    return d


MASTERS = {
    "serat": {
        "manifest": {"id": "serat", "name": "Serat", "version": "1.0.0", "description": "Undangan editorial berbasis fotografi dengan tipografi besar, reveal huruf bertahap, dan parallax halus.",
                     "required_package": "essential", "category": "wedding", "style_tags": ["Editorial", "Motion"],
                     "default_colors": {"paper": "#f3ede4", "ink": "#1d1a17", "accent": "#9c6b3f"}, "default_fonts": {"display": "Bodoni Moda", "body": "Jost"}},
        "slots": [slot("cover-art", "assets/cover.webp", "cover", "Foto sampul", "Latar sampul layar penuh, diganti otomatis oleh foto sampul pelanggan bila tersedia", 1200, 1600, False, 0, 0, "cover"),
                  slot("interlude-art", "assets/interlude.webp", "interlude", "Foto jeda", "Gambar layar penuh dengan parallax vertikal", 1600, 1200, False, 0, 0.18, "cover")],
        "hotspots": [],
        "files": {"assets/cover.webp": "a_wed_1", "assets/interlude.webp": "a_wed_3"},
        "theme_map": {"cover-art": "a_{c}_1", "interlude-art": "a_{c}_3"},
        "colors": {"wedding": {"paper": "#f3ede4", "ink": "#1d1a17", "accent": "#9c6b3f"}, "engagement": {"paper": "#f6eeee", "ink": "#2b1f24", "accent": "#b06a7a"}, "birthday": {"paper": "#f1ede6", "ink": "#16161d", "accent": "#c08a2d"}},
        "fonts": {"wedding": {"display": "Bodoni Moda", "body": "Jost"}, "engagement": {"display": "Italiana", "body": "Jost"}, "birthday": {"display": "DM Serif Display", "body": "Jost"}},
        "names": {"wedding": "Serat Kenangan", "engagement": "Serat Janji", "birthday": "Serat Usia"},
    },
    "taman": {
        "manifest": {"id": "taman-lentera", "name": "Taman Lentera", "version": "1.0.0", "description": "Lapisan botani yang bergerak mandiri, gerbang bunga yang terbuka, dan kelopak yang jatuh perlahan.",
                     "required_package": "alive", "category": "wedding", "style_tags": ["Botanical", "Multilayer", "Illustrated"],
                     "default_colors": {"paper": "#f6f3ec", "ink": "#2f3b2f", "accent": "#7d8f69", "wash": "#e9eee2"}, "default_fonts": {"display": "Gilda Display", "body": "Karla"}},
        "slots": [slot("arch", "assets/arch.webp", "cover", "Bingkai lengkung bunga", "Bingkai di sekitar foto sampul, area tengah harus kosong", 800, 1200, True, 2),
                  slot("garland", "assets/garland.webp", "global", "Rangkaian gantung", "Lapisan atas yang berayun dan bergerak dengan scroll", 1200, 800, True, 3, 0.08),
                  slot("corner-left", "assets/corner.webp", "global", "Bunga sudut kiri", "Lapisan depan kiri bawah", 1000, 1000, True, 4, 0.12),
                  slot("corner-right", "assets/corner.webp", "global", "Bunga sudut kanan", "Lapisan depan kanan bawah (dicerminkan otomatis)", 1000, 1000, True, 4, 0.12)],
        "hotspots": [{"id": "open-seal", "slot": "arch", "x": 38, "y": 82, "w": 24, "h": 14, "action": "open"}],
        "files": {"assets/arch.webp": "b_wed_arch", "assets/garland.webp": "b_wed_hang", "assets/corner.webp": "b_wed_corner", "assets/demo-cover.webp": "a_wed_1"},
        "theme_map": {"arch": "b_{c}_arch", "garland": "b_{c}_hang", "corner-left": "b_{c}_corner", "corner-right": "b_{c}_corner"},
        "colors": {"wedding": {"paper": "#f6f3ec", "ink": "#2f3b2f", "accent": "#7d8f69", "wash": "#e9eee2"}, "engagement": {"paper": "#fbf3f1", "ink": "#4a2f35", "accent": "#c48b92", "wash": "#f4e2e0"}, "birthday": {"paper": "#fff7ea", "ink": "#3a2a1a", "accent": "#e07b39", "wash": "#fde9cf"}},
        "fonts": {"wedding": {"display": "Gilda Display", "body": "Karla"}, "engagement": {"display": "Gilda Display", "body": "Karla"}, "birthday": {"display": "Fraunces", "body": "Karla"}},
        "names": {"wedding": "Taman Melati", "engagement": "Taman Peoni", "birthday": "Taman Tropika"},
    },
    "gerbang": {
        "manifest": {"id": "gerbang-kisah", "name": "Gerbang Kisah", "version": "1.0.1", "description": "Perjalanan sinematik 2.5D melewati gerbang menuju paviliun, dengan kamera berlapis dan objek interaktif.",
                     "required_package": "story", "category": "wedding", "style_tags": ["Cinematic", "Interactive", "Multilayer", "Traditional"],
                     "default_colors": {"night": "#1a120c", "dusk": "#3b2617", "glow": "#e2b25a", "ink": "#f6ead6", "soft": "#cdb99a"}, "default_fonts": {"display": "Marcellus", "body": "Figtree"}},
        "slots": [slot("gate", "assets/gate.webp", "gate", "Gerbang utama", "Objek tengah scene pembuka; kamera masuk melalui pintu", 800, 1200, True, 2, 0.6),
                  slot("pavilion", "assets/pavilion.webp", "pavilion", "Paviliun", "Bangunan latar scene kedua", 1200, 800, True, 1, 0.3),
                  slot("fore", "assets/fore.webp", "global", "Vegetasi depan", "Bingkai depan kiri-kanan, tengah harus transparan", 1200, 800, True, 5, 1.0)],
        "hotspots": [{"id": "gate-door", "slot": "gate", "x": 40, "y": 52, "w": 20, "h": 30, "action": "enter"},
                     {"id": "lantern", "slot": "pavilion", "x": 44, "y": 30, "w": 12, "h": 18, "action": "schedule"}],
        "files": {"assets/gate.webp": "c_wed_gate", "assets/pavilion.webp": "c_wed_pavilion", "assets/fore.webp": "c_wed_fore"},
        "theme_map": {"gate": "c_{c}_gate", "pavilion": "c_{c}_pavilion", "fore": "c_{c}_fore"},
        "colors": {"wedding": {"night": "#1a120c", "dusk": "#3b2617", "glow": "#e2b25a", "ink": "#f6ead6", "soft": "#cdb99a"}, "engagement": {"night": "#14182b", "dusk": "#3a2b48", "glow": "#f2a7b8", "ink": "#f7eef0", "soft": "#cdbfcf"}, "birthday": {"night": "#0c1030", "dusk": "#2b1d5c", "glow": "#f4c35a", "ink": "#fbf4e6", "soft": "#c9c2e0"}},
        "fonts": {"wedding": {"display": "Marcellus", "body": "Figtree"}, "engagement": {"display": "Shippori Mincho", "body": "Figtree"}, "birthday": {"display": "Abril Fatface", "body": "Figtree"}},
        "names": {"wedding": "Gerbang Keraton", "engagement": "Gerbang Sakura", "birthday": "Gerbang Karnaval"},
    },
}
DESC = {"wedding": "untuk pernikahan", "engagement": "untuk lamaran", "birthday": "untuk ulang tahun"}


def img(name):
    return Image.open(f"{SRC}/{name}.webp").convert("RGBA")


def webp(im, q=80):
    b = io.BytesIO(); im.save(b, "WEBP", quality=q, method=6); return b.getvalue()


def hexrgb(h):
    h = h.lstrip("#"); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def fit_cover(im, w, h):
    r = max(w / im.width, h / im.height)
    im = im.resize((int(im.width * r) + 1, int(im.height * r) + 1), Image.LANCZOS)
    l, t = (im.width - w) // 2, (im.height - h) // 2
    return im.crop((l, t, l + w, t + h))


def thumb(key, c, colors):
    W, H = 720, 960
    if key == "serat":
        base = fit_cover(img(f"a_{c}_1"), W, H)
        shade = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(shade)
        for y in range(H): d.line([(0, y), (W, y)], fill=(0, 0, 0, int(170 * max(0, (y - H * .45) / (H * .55)))))
        base.alpha_composite(shade)
        d = ImageDraw.Draw(base); d.rectangle([40, H - 120, W - 40, H - 118], fill=hexrgb(colors["paper"]) + (255,))
        return base
    if key == "taman":
        base = Image.new("RGBA", (W, H), hexrgb(colors["wash"]) + (255,))
        photo = fit_cover(img(f"a_{c}_1"), 380, 560)
        mask = Image.new("L", photo.size, 0); ImageDraw.Draw(mask).rounded_rectangle([0, 0, 380, 560], radius=190, fill=255)
        base.paste(photo, (170, 190), mask)
        arch = img(f"b_{c}_arch"); arch.thumbnail((640, 900)); base.alpha_composite(arch, ((W - arch.width) // 2, (H - arch.height) // 2))
        hang = img(f"b_{c}_hang"); hang = hang.resize((W + 80, int(hang.height * (W + 80) / hang.width))); base.alpha_composite(hang, (-40, -60))
        return base
    base = Image.new("RGBA", (W, H)); d = ImageDraw.Draw(base)
    a, b = hexrgb(colors["night"]), hexrgb(colors["dusk"])
    for y in range(H):
        t = y / H; d.line([(0, y), (W, y)], fill=tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3)) + (255,))
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0)); ImageDraw.Draw(glow).ellipse([160, 300, 560, 760], fill=hexrgb(colors["glow"]) + (90,))
    base.alpha_composite(glow.filter(ImageFilter.GaussianBlur(80)))
    gate = img(f"c_{c}_gate"); gate.thumbnail((560, 800)); base.alpha_composite(gate, ((W - gate.width) // 2, H - gate.height - 40))
    fore = img(f"c_{c}_fore"); fore = fore.resize((int(fore.width * H / fore.height * 1.0), H)); base.alpha_composite(fore, ((W - fore.width) // 2, 0))
    return base


def write_zip(path, files):
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in sorted(files.items()):
            z.writestr(name, data)


def build():
    shutil.rmtree(DIST, ignore_errors=True); os.makedirs(f"{DIST}/masters"); os.makedirs(f"{DIST}/themes")
    kit = open(f"{ROOT}/_shared/vendor/ryne-kit.js", "rb").read()
    for key, m in MASTERS.items():
        man = dict(m["manifest"])
        man.update({"runtime": "ryne-runtime@1", "entry": "index.html",
                    "bindings": ["invitation.title", "headline", "hosts", "events", "labels", "guest.name", "cover.photo"],
                    "optional_sections": ["gallery", "story", "dresscode", "gift", "rsvp", "wishes", "music"],
                    "capabilities": ["schedule", "location", "rsvp", "wishes", "gift", "music", "gallery", "story"],
                    "performance_budget_kb": 2500})
        files = {"manifest.json": json.dumps(man, indent=2), "assets.json": json.dumps({"standard": "ryne.assets@1", "slots": m["slots"], "hotspots": m["hotspots"]}, indent=2),
                 "vendor/ryne-kit.js": kit, "thumbnail.webp": webp(thumb(key, "wed", m["colors"]["wedding"]), 78)}
        for f in ("index.html", "style.css", "motion.js"):
            files[f] = open(f"{ROOT}/{key}/{f}", "rb").read()
        for dst, src in m["files"].items():
            files[dst] = open(f"{SRC}/{src}.webp", "rb").read()
        write_zip(f"{DIST}/masters/{man['id']}-{man['version']}.zip", files)
        for cat, (c, slug_suffix) in CATS.items():
            demo = {"gallery": [{"src": "assets/demo/g1.webp"}, {"src": "assets/demo/g2.webp"}, {"src": "assets/demo/g3.webp"}], "cover": {"photo": "assets/demo/cover.webp"}}
            theme = {"standard": "ryne.theme@1", "id": f"{man['id']}-{slug_suffix}", "name": m["names"][cat], "category": cat, "collection": man["required_package"],
                     "description": f"{man['description']} Variasi {DESC[cat]}.", "style_tags": man["style_tags"], "colors": m["colors"][cat], "fonts": m["fonts"][cat],
                     "slots": {sid: f"assets/{sid}.webp" for sid in m["theme_map"]}, "demo": demo}
            tf = {"theme.json": json.dumps(theme, indent=2), "thumbnail.webp": webp(thumb(key, c, m["colors"][cat]), 78)}
            for sid, src in m["theme_map"].items():
                tf[f"assets/{sid}.webp"] = open(f"{SRC}/{src.format(c=c)}.webp", "rb").read()
            for i, n in enumerate([1, 2, 3]):
                tf[f"assets/demo/g{i + 1}.webp"] = open(f"{SRC}/a_{c}_{n}.webp", "rb").read()
            tf["assets/demo/cover.webp"] = open(f"{SRC}/a_{c}_1.webp", "rb").read()
            write_zip(f"{DIST}/themes/{man['id']}__{theme['id']}.zip", tf)
    print("built", os.listdir(f"{DIST}/masters"), len(os.listdir(f"{DIST}/themes")))


if __name__ == "__main__":
    build()
