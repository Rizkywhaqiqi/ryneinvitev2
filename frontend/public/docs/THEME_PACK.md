# Theme Asset Pack — `ryne.theme@1`

A theme pack re-skins an approved master without touching its HTML/CSS/JS. Movement, depth, camera, timing and transitions stay identical.

```
theme.zip
├── theme.json
├── thumbnail.webp
└── assets/            replacement images, plus optional assets/demo/* photos for the catalog demo
```

```json
{
  "standard": "ryne.theme@1",
  "id": "gerbang-kisah-pernikahan",
  "name": "Gerbang Keraton",
  "category": "wedding",
  "collection": "story",
  "description": "…",
  "style_tags": ["Cinematic", "Traditional"],
  "colors": { "night": "#1a120c", "glow": "#e2b25a" },
  "fonts": { "display": "Marcellus", "body": "Figtree" },
  "slots": { "gate": "assets/gate.webp", "pavilion": "assets/pavilion.webp", "fore": "assets/fore.webp" },
  "demo": { "cover": { "photo": "assets/demo/cover.webp" }, "gallery": [{ "src": "assets/demo/g1.webp" }] }
}
```

Import: Superadmin → Template & Tema → master → "Impor Theme Asset Pack". Validation report per slot: `replaced`, `master_default` (not provided, master asset kept), `missing_file`, `incompatible` (e.g. JPEG for a transparent slot), `unknown_slot` (ignored). Re-importing the same `id` updates the theme and increments its revision. New themes start as `draft`; publish from the list or Studio.

Workflow for a new variation (e.g. Japanese Garden from the Javanese gate master):
1. Studio → "Duplikat" the closest theme, or click "Spesifikasi aset" to download the JSON spec. It lists every replaceable slot with dimensions, transparency, current reference asset URL and a ready-to-use AI generation prompt.
2. Produce assets externally at the listed sizes (WebP with alpha for transparent slots).
3. Zip as above, import, check the report, adjust position/size/colors in Studio, preview mobile/desktop, publish.

Create a new master only when the layout, scene composition, animation sequence, navigation model or interaction system must change.
