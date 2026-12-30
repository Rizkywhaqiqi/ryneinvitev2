# Historical test results — Phases 1–2 (December 2026)

These are the earlier project team's reported results, not a re-run for the hardening branch. See PRODUCTION_READINESS.md for the current review and validation limitations.

Environment: preview container, Rust 1.101 → `wasm32-unknown-unknown`, `worker` 0.10, Wrangler 4.177 `wrangler dev --local` (Miniflare D1 + R2 simulation), Vite 6 production build.

## Build
| Check | Result |
|---|---|
| Rust compiles to Workers WASM (`cargo build --release --target wasm32-unknown-unknown` + `worker-build`) | PASS — 1.0 MB wasm |
| Wrangler local dev serves Worker | PASS |
| D1 migrations 0001/0002 apply locally | PASS |
| `tsc --noEmit` strict | PASS |
| `vite build` | PASS — 310 KB JS (95 KB gzip), 23 KB CSS |
| Real Cloudflare deploy (`wrangler deploy`, remote D1/R2) | NOT EXECUTED — requires the owner's Cloudflare account |

## Backend acceptance — `tests/test_worker_e2e.py` → `test_reports/worker_e2e.json` (37/37 PASS)
Auth & roles, CSRF enforcement, wrong password, catalog count, server-side launch price, self-referral rejection, DOKU honestly reports `payment_not_configured`, restricted template blocked by entitlement (create + theme switch), pending entitlement allows draft only, single-use entitlement, unpaid publish blocked (402), complimentary grant, ownership isolation, publish snapshot, runtime CSP sandbox, snapshot privacy, 96-bit guest tokens, guest lookup returns name only, RSVP upsert on repeat visits, wishes, private guest list, unpublish removes snapshot, ZIP Slip / external dependency / unsafe SVG / fake image / ZIP-bomb ratio / non-ZIP rejection, **10 concurrent orders against 3 remaining promo slots → exactly 3 promo prices**, normal price after exhaustion, public remaining counter.

## Template pipeline (executed through the real admin API)
| Check | Result |
|---|---|
| 3 master ZIP imports → quarantine → approve | PASS |
| 9 Theme Asset Pack imports with per-slot validation report | PASS (all slots `replaced`) |
| Master re-import as new version (gerbang-kisah 1.0.1) while 1.0.0 stays approved; published snapshots pin their version | PASS |
| Replaceable backgrounds/layers, hotspot positions, colours, fonts via Studio with live postMessage preview | PASS (UI test iteration 1–2) |
| Sandbox isolation on demo, preview and published renders | PASS (CSP header + iframe sandbox verified) |

## Frontend (testing agent, Playwright, 1920px + 390px) — `test_reports/iteration_1.json`, `iteration_2.json`
Home, catalog filters/search, template detail live preview (mobile/desktop), pricing comparison, register/login, checkout (order + honest DOKU message), draft creation, editor autosave + live preview + publish gating, admin overview/templates/config/grant, Story publish → public `/u/<slug>`, guests (add, copy, WhatsApp, CSV), Studio. Iteration 1 found 3 bugs (mobile overflow ×2, baked checkerboard asset) + design notes; all fixed and verified in iteration 2.

## Not executed / not built (honest status)
- DOKU Checkout, notifications, reconciliation, refunds — Phase 3 (no credentials yet). No payment can succeed; publishing a paid package currently requires a Superadmin complimentary grant (audited).
- Coupons (schema only), referral commission ledger/campaigns/withdrawals (schema + attribution only), QR Guest Pass & check-in, package upgrade, profit guard UI, Turnstile bot protection.
- Cloudflare Cache API purge is per-colo; published pages use `max-age=300` so changes propagate within 5 minutes globally.
- Theme/launch artwork is AI-generated with key-out transparency; a few faint edge artefacts remain (notably Gerbang Karnaval foliage). Replace with professionally produced alpha WebP via Theme Asset Packs before launch.
- Rate-limit binding runs in local simulation; production limits should be tuned in `wrangler.toml`.
- Terms/Privacy are drafts requiring legal review; support email placeholder.
