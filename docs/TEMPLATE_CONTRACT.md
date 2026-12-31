# RyneInvite Template Contract — `ryne-runtime@1`

Master templates are created outside RyneInvite and imported by a Superadmin as a ZIP. The platform never dictates layout, navigation, scenes, animation, camera or interaction — it only provides data, replaceable assets, and a small trusted bridge.

## 1. ZIP structure

```
template.zip
├── manifest.json      required
├── index.html         required (the only HTML file allowed)
├── style.css          required
├── motion.js          required (animation, navigation, camera, optional game logic)
├── assets.json        required (replaceable asset slots + hotspots)
├── thumbnail.webp     required
├── assets/            images (webp/png/jpg), safe svg, mp3
└── vendor/            optional approved local dependencies (e.g. ryne-kit.js, a Canvas library)
```

Limits: ZIP ≤ 25 MB, ≤ 400 files, each file ≤ 8 MB, extracted total ≤ 60 MB, suspicious compression ratio rejected. Paths with `..`, absolute paths, backslashes, symlinks, hidden files or non `[A-Za-z0-9-_./]` names are rejected. Binary files are checked by magic bytes; text must be UTF-8. SVG with scripts, event handlers, `javascript:`, `foreignObject`, entities or external links is rejected. Any external URL other than `fonts.googleapis.com` / `fonts.gstatic.com` is rejected.

## 2. manifest.json

```json
{
  "id": "serat", "name": "Serat", "version": "1.0.0", "description": "…",
  "required_package": "essential | alive | story",
  "category": "wedding", "style_tags": ["Editorial", "Motion"],
  "runtime": "ryne-runtime@1", "entry": "index.html",
  "bindings": ["headline", "hosts", "events"],
  "optional_sections": ["gallery", "story", "dresscode", "gift", "rsvp", "wishes", "music"],
  "capabilities": ["schedule", "location", "rsvp", "wishes", "gift", "guestpass", "music", "gallery", "story"],
  "default_colors": { "paper": "#f3ede4" }, "default_fonts": { "display": "Bodoni Moda", "body": "Jost" }
}
```
`required_package` is only the default collection — Superadmin can reassign collection per theme. A new `version` is required for every re-import; published invitations keep the version they were published with.

## 3. Customer data contract `ryne.data@1`

Available as `Ryne.data` (read only display data — never account, payment, or guest-list data):

| Key | Shape |
|---|---|
| `contract` | `"ryne.data@1"` |
| `invitation` | `{ id, slug, title, category }` |
| `labels` | category terminology: `hosts, host_role, events, story, opening, closing, to` |
| `headline`, `quote` | string, `{ text, source }` |
| `cover` | `{ photo }` |
| `background` | `{ photo }` — latar isi opsional; hanya master dengan dukungan background yang mengeksposnya. Kosong kembali ke desain bawaan. URL media milik undangan yang sama. |
| `hosts[]` | `{ name, full_name, parents, age, photo }` (couple, celebrant, owner) |
| `events[]` | `{ id, name, date (YYYY-MM-DD), start, end, timezone, venue: { name, address, map_url } }` |
| `rundown[]` | `{ time, title }` |
| `gallery[]` | `{ src, caption }` |
| `story[]` | `{ year, title, text }` |
| `dresscode` | `{ text, colors[] }` |
| `gift` | `{ accounts[]: { bank, number, holder }, address }` |
| `rsvp`, `wishes`, `guestpass` | `{ enabled, max_pax }`, `{ enabled }`, `{ enabled }` |
| `music` | `{ src, title }` |
| `sections` | `{ gallery: false, … }` visibility toggles |
| `guest` | `{ name, pax }` injected at runtime for guest links only |

All fields are optional; templates must tolerate missing values. New fields are only ever added (backward compatible).

## 4. Declarative binding (SDK, injected automatically as `/api/rt/sdk.js`)

- `data-bind="hosts.0.name"` → textContent (never HTML). `data-format="date-long|date|date-dots|day|daynum|month|year|upper|initial"`.
- `data-bind-src="cover.photo"` → `src` on img/audio, otherwise `background-image`.
- `data-repeat="events"` + child `<template>`; inside, paths starting with `.` are relative (`.venue.name`). `data-limit`, `data-repeat-tag`, `data-repeat-class`; clones receive `--i`.
- `data-if="gift.accounts"` / `data-if="!.photo"`, `data-section="gallery"` (customer toggle).
- JavaScript: `Ryne.ready(cb)`, `Ryne.on('data'|'theme'|'guest', cb)`, `Ryne.get(path)`, `Ryne.format`, `Ryne.countdown(date, time)`, `Ryne.reducedMotion`, `Ryne.lowPower`, `Ryne.mode` (`demo|preview|live`).

### Optional customer background (all collections)
- To enable the editor's background picker for a new master, include `"background_photo"` in manifest.capabilities and an `<img data-ryne-background-photo hidden alt="">` slot in index.html.
- Place the slot behind content/foreground layers using the master's CSS; set `pointer-events: none`, ensure `[hidden] { display: none !important; }`, and use a readable tint/glass effect suited to that master. The runtime sets only a validated customer-media URL, clears it when returning to the default, and does not change motion/camera/game layers.
- Serat's original approved master is supported by the runtime compatibility adapter without re-uploading a ZIP. Other existing masters require an opt-in version with a correctly positioned slot; do not blindly add the capability to a master which has not been designed for it.
- Shared photo fields and R2 limits are unchanged; the same cover URL can be reused without an additional upload.

## 5. Trusted actions (`Ryne.action(name, payload) → Promise`)

`schedule.open`, `location.open {event,url}`, `gift.open`, `gift.copy {text}`, `rsvp.submit {name, attendance: hadir|tidak|ragu, pax}`, `wish.submit {name, message}`, `wishes.list`, `guestpass.get`. The parent application validates the sender frame and payload, then performs the request. Nothing else is reachable.

## 6. assets.json (`ryne.assets@1`)

```json
{ "slots": [{ "id": "gate", "file": "assets/gate.webp", "scene": "gate", "purpose": "Gerbang utama", "role": "…",
  "width": 800, "height": 1200, "aspect": "800:1200", "transparent": true, "x": null, "y": null, "w": null, "h": null,
  "anchor": "center", "origin": "50% 50%", "rotation": 0, "opacity": 1, "z": 2, "depth": 0.6, "fit": "contain",
  "crop": "50% 50%", "replaceable": true, "optional": false }],
  "hotspots": [{ "id": "gate-door", "slot": "gate", "x": 40, "y": 52, "w": 20, "h": 30, "action": "enter" }] }
```

Markup: `<div data-ryne-slot="gate"><img src="assets/gate.webp"></div>`. Studio overrides are applied as CSS custom properties on the slot element: `--slot-x, --slot-y, --slot-w, --slot-h, --slot-r, --slot-o, --slot-z`, plus `object-fit/object-position` on the inner image. **Rule:** template CSS consumes these variables for static placement (`left/top/width/rotate/opacity/z-index`) while motion code animates `transform` on a parent layer or the inner image. This is why replacing or repositioning an asset never breaks the animation.

Hotspots are `<button data-ryne-hotspot="id">` placed *inside* their slot element using `--hs-x/--hs-y/--hs-w/--hs-h` (percent of the slot), so they stay aligned when the layer is moved or resized.

## 7. Runtime isolation

Rendered via `/api/render/*` with a response CSP including `sandbox allow-scripts` (opaque origin, no cookies/storage, no top navigation, no popups), `connect-src 'none'`, scripts only from `/api/rt/` plus a per-response nonce, and `frame-ancestors` limited to the app origin. Embedded with `<iframe sandbox="allow-scripts">`. In production set `RUNTIME_ORIGIN` to a separate hostname (e.g. `rt.ryneinvite.com`) routed to the same Worker.

## 8. Example

`/docs/serat-1.0.0-example.zip` is a complete working master (the Essential launch template) that can be studied and re-imported with a new version number.

