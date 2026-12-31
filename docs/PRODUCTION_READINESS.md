# RyneInvite v2 — audit and launch gates

Audit baseline: main commit 2c1181084775a0dbcabe61f923b360b6806ce2ca. This branch prepares staging; it does not authorize production deployment or live payment activation.

## Product confirmed in current source
- Three collections, not three forced visual engines. Allow lower-collection templates in higher packages. One entitlement per invitation.
- Normal / launch: Essential Rp79k/Rp49k, Alive Rp149k/Rp109k, Story Rp199k/Rp149k, global first 100 paid launch slots. Three event categories: wedding, engagement, birthday.
- 3 master implementations; theme assets are separate; repository contains template source/asset content, importer, theme studio and runtime. Earlier test report describes nine variants imported locally; actual fresh remote D1/R2 initialization has not been performed.
- QR is flagged for Alive and Story and music upload only Story in current seed, conflicting with earlier product discussions (QR Story, music Alive+). Confirm before choosing final policy; do not silently change paid entitlements. Guest, gallery, storage, QR and active-day limits are nullable in the current seed, not a production quota specification. Require final finite quotas, active/retention periods, and clear pricing before launch.

## Prepared in this branch
| Priority | Issue found | Change |
|---|---|---|
| P0 | Registration gave privileged role from self-entered email | Customer-only registration; revoke legacy admin sessions and require trusted admin reapproval |
| P0 | Google login absent | Server-side OAuth, state/PKCE, signed ID token, user identity table, button and referral preservation on new signup |
| P0 | Linux path mismatches | Canonical Cargo.toml/Cargo.lock, invitations.rs, migrations folder and index.css; TS import corrections |
| P0 | Missing runtime secret produced predictable preview token | Strict secret requirement; no validation with missing or malformed key |
| P0 | Gateway endpoint placeholder | Sandbox-only signed DOKU Checkout + signed notification + atomic D1 entitlement/promotion activation; disabled by default |
| P0 | Promo reservations orphanable on order failure | Create reservation, order, item, entitlement in one D1 batch |
| P1 | Storage counted images only; parallel uploads could exceed quota | Count all bytes and atomically reserve quotas; rollback metadata on R2 write failure |
| P1 | First-publication timestamp overwritten | Preserve initial published_at |
| P1 | Expired guest token response / loose map checks / CSRF logout | Check active_until, no-store, strict host allowlist and session CSRF |
| P1 | Price advertised unfinished QR | Label QR as in development wherever package cards/comparison appear |
| P0 | Missing reproducible checks and secret hygiene | CI, root ignore, deployment manual and isolated migration tests |
| P0 | Template build and seed hardcoded to Emergent path | Portable ZIP builder, explicit local admin-only seeding, CI pack contract tests |

## Still required, in launch order
1. **Build and staging:** run CI with exact lockfiles; set up actual Cloudflare staging Worker/D1/R2, validate bindings and migration history. The initial CI run passed exact frontend dependency and Rust checks; staging remains untested. Confirm secured admin bootstrap, real Google callback, suspended accounts, concurrency/replay, and legacy collision handling; email/password verification and recovery still need implementation.
2. **DOKU:** confirm merchant sandbox response header/URL shape, status polling, uncertain request recovery, provider expiry checks, refund handling, settlement, and duplicate/delayed notifications. The sandbox adapter intentionally cannot process production payments and holds unresolved promo reservations; safe reconciliation/release is not yet implemented. The public browser redirect must never unlock an entitlement.
3. **Paid entitlements and limits:** choose final quotas; snapshot package rights at payment, enforce data-level gallery/music refs and guest/QR limits. Current code joins dynamic package configuration. Upgrade/renewal, archive and paid entitlements on old versions require tests. Verify no customer can replace data with references to someone else's media.
4. **Media:** draft and published media separate; current objects are addressable through public proxy even before publishing. Private draft access, ownership-safe manifest, media deletion/replacement, quota reconciliation after interrupted upload, file dimensions/decoding, R2 orphan cleanup, published asset lifecycle/retention. Set upload limits before reading request bodies and cap anonymous requests.
5. **Template product:** test external ZIP imports with independent master/theme packs, migrated version pinning, demo/preview/public render, SDK actions (including hotspots and original game templates), no external data leaks, per-scene assets, reduced motion, accessibility and low-end mobile. Preserve existing three collections. Template code delivered to browsers is not impossible to copy; source ZIP must stay private. Independent runtime origin and strict CSP required. Validate safe SVGs and actual visual quality.
6. **Commerce:** coupon reservation/redemption, seasonal referral commissions, ledger validation/withdrawal, anti-self-referral/fraud, payout and refund reversal. Price/commission snapshots, Profit Guard with real DOKU costs and measured Cloudflare usage. Do not assume margin before measuring. Add order resume, expiration/retry UI and support. Do not represent this adapter as live merchant acceptance.
7. **Guest Pass & QR:** actual QR rendering tied to a unique registered guest, Story-only if confirmed; check-in atomically with authorized staff, repeated viewing allowed. QR currently only schema/UI placeholder. Add RSVP abuse controls / Turnstile; protect guest private data and CSV formula injection.
8. **Operational readiness:** global cache invalidation (currently up to five minutes), expiry-aware caching, domain/TLS, privacy and terms review and support contact, backup/restore, logs with no secrets, rate-limit and load testing, measured cost guard, monitoring and rollback. Run staging acceptance with realistic 2 accounts/2 devices and mobile before inviting paying customers.

## Validation for this audit
- Offline SQLite migrations and payment-state/identity invariants: 4 tests PASS (not a Cloudflare test).
- TypeScript check and Vite build with the actual lockfile: PASS in GitHub Actions initial run 52769882401.
- Rust check, release WASM compilation and Rust unit tests (4/4): PASS in GitHub Actions initial run 52769882401. Database CI job also passed. New portable pack build/contract check added in follow-up commit.
- Browser end-to-end, real Google OAuth, DOKU sandbox and Cloudflare deploy: NOT RUN. Do not release until staging passes.

## Follow-up security and flow hardening (30 Dec 2026)
The second security pass replaces the original findings about public draft media, arbitrary data fields, shared HTML cache and concurrent quota checks. See SECURITY.md for the exact implementation and limitations. The security candidate commit 830f94ce0468518cc7cfe729e2f71e57e4cc9907 passed GitHub Actions frontend, Rust WASM check/unit/release build, SQLite and template-pack jobs (run 52779280881). Five SQLite tests include atomic pending-order limits and migration defaults. New CI jobs exercise the disposable Worker/D1/R2 HTTP flow, run a redacted Git history scan and check runtime dependencies. Their results must be reviewed separately; passing build jobs do not certify a live deployment.

Customer path: registration → select collection → order → text-only draft while awaiting payment → verified entitlement → media/guests/edit → successful save → publish → public snapshot → hide/delete. History supports retrying pending orders. Guest links remain repeatable. No QR, coupon redemption, referral withdrawal, production payment or account recovery is implied to be operational. Do not advertise unfinished features as live.

Before staging apply migration 0005, ensure direct public R2 access is disabled, purge old CDN paths and migrate any legacy public media. Previously cached/downloaded copies cannot be recalled. Confirm the provisional backfill defaults and storage limits. New live render/media requests deliberately check D1/R2 rather than serve stale shared cache; measure cost and latency under representative traffic.

### Verified HTTP and dependency scan results
Run 52779919349: local disposable Worker/D1/R2 suite passed **47/47** (ownership, private previews/uploads, publish/unpublish, paid and pending entitlements, ZIP validation, RSVP, concurrent promotion allocations); Git history secret scan passed. Dependency audit initially found 5 frontend vulnerabilities (4 high) and 6 Rust ZIP advisories (one critical). Patched dependency generation run 52781369748 upgraded React Router to 7.18.5, ZIP to 9.0.5, adapted filename validation, and removed unused Axios, Recharts and Emergent development dependencies. It passed frontend build, Rust check and 6 Rust unit tests; frontend audit returned 0 vulnerabilities among 146 packages. Full regression and RustSec scan on the integrated revision are still required before merge. Chrono transitive maintenance warning has no patched version reported; evaluate upstream Worker dependency separately.


## Launch hardening candidate (31 Dec 2026)
- Migration 0008 snapshots package rights for each reserved/granted entitlement, including legacy rows at their currently configured values. Historical rights that were never recorded cannot be reconstructed. Package price, QR and music policy is not changed by this migration.
- Checkout accepts a per-user idempotency key; same payload returns the original invoice even after a retry or simultaneous requests. Conflicting package/referral reuse is rejected. Customer can cancel a pending order only before any DOKU attempt; revocation of its entitlement and release of reserved promotion are atomic. Quota reductions below existing commitments are blocked. Uncertain or submitted payments continue to require merchant reconciliation.
- Profile and password updates are validated before a single atomic batch; wrong password cannot partially save profile. Expired logout clears cookies; active logout still requires CSRF. Browser-origin mutations are checked against exact request origin, except the signed merchant webhook. Google accounts no longer display misleading password-change fields.
- Customer dashboard uses mobile-friendly order cards, explicit load errors, loading and retry states, payment-aware actions, and accessible navigation. Editor warns before browser unload with unsaved data. Referral text does not promise unsupported payouts.
- `ORDERS_ENABLED=false` disables new order creation and payment requests; set explicitly on the production preparation configuration. The sandbox flag remains separate. Real-money sales remain blocked; do not activate live credentials before recovery, refund, reconciliation and merchant acceptance testing. 
- Still required: verified email/reset or policy restricting production auth to verified identity provider, administrator MFA, abuse/rate-limit load testing, guest QR admission, media lifecycle and retention, real coupon/referral settlement, backup/rollback, approved business/legal/support details and staging acceptance on physical devices. No production-ready claim.

- Production preparation explicitly uses `AUTH_GOOGLE_ONLY=true` while email verification/recovery is not implemented. Password registration/login remain available in staging for regression testing. On the staging custom alias, OAuth starts on its configured canonical callback host before creating a host-only state cookie; no extra redirect URI is assumed to be registered.
