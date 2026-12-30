# RyneInvite — PRD / Progress

## Original problem statement (summary)
Commercial MVP of RyneInvite (PT Ryneproject Creative Labs): premium Indonesian digital invitation SaaS. Mandatory stack: React + TypeScript + Vite + Tailwind; Rust Cloudflare Workers (workers-rs) + D1 + R2; DOKU Checkout; Wrangler. Three permanent packages (Essential Rp79.000→49.000, Alive Rp149.000→109.000, Story Rp199.000→149.000) with launch promo for first 100 paid invitations; one purchase = one invitation; template-agnostic runtime importing external master ZIPs + theme asset packs; secure sandboxed runtime; lightweight Studio; customer dashboard/editor; guests/RSVP/QR; coupons; unified referral; Superadmin; profit guard. Full spec in conversation (sections 1–36).

## User choices
- Build exactly as specified (Rust + Wrangler local simulation in preview; deploy to own Cloudflare).
- Deliver Phases 1–2 first. DOKU credentials not yet available.
- Superadmin: ryneproject@gmail.com.
- Categories: Wedding, Engagement, Birthday; 3 masters (one per package) × 3 category themes = 9 variations.

## Architecture
- `worker/` Rust Worker: auth (PBKDF2, hashed sessions, CSRF), catalog/pricing/promo reservation, invitations/entitlements/publication snapshots (R2 PRIVATE `snap/`), guests/RSVP/wishes, template importer (validation/quarantine/approval), runtime render with CSP sandbox, admin APIs. `migrations/` D1 schema (all 28 entities) + seed.
- `templates/` masters (serat=Essential editorial, taman-lentera=Alive botanical multilayer, gerbang-kisah=Story cinematic 2.5D interactive), shared `ryne-kit.js`, build + seed tools.
- `frontend/` Vite SPA; `InvitationFrame` trusted postMessage bridge.
- `backend/server.py` = preview-only reverse proxy to `wrangler dev` (supervisor constraint). No business logic.

## Implemented (2026-12-30)
- Phase 1: visual identity (glass + editorial), 3 masters + 9 themes, catalog/filters/search, detail live preview, pricing + comparison, master/theme ZIP import, Studio (slots, transforms, colours, fonts, hotspots, mobile/desktop), asset spec export with AI prompts, versioning.
- Phase 2: Rust backend, D1/R2, auth, dashboard (6 sections), editor with live preview/autosave/media upload, entitlement enforcement, publish/unpublish snapshots, guest management (links, WhatsApp, CSV), RSVP & wishes, Superadmin (overview, templates, packages/promo config, customers + complimentary grant, invitations, orders, audit).
- Tests: 37/37 backend e2e; 2 frontend testing iterations, all issues fixed.

## Backlog
- P0 (Phase 3): DOKU Checkout (signed requests, notifications, idempotent activation, reconciliation, expiry, refunds); coupons; referral commission ledger + seasonal campaigns + withdrawals; QR Guest Pass + scanner check-in; package upgrade.
- P1: profit guard UI, Turnstile, payment reconciliation dashboard, storage usage per customer, data retention jobs (scheduled), category editor UI.
- P2: professionally produced alpha artwork, more masters/themes, separate runtime hostname in production.
