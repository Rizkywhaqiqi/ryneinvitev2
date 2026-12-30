# Security notes

## Template runtime isolation
- Uploads only by `superadmin` sessions (role assigned by a trusted database operator; registration always creates customers).
- ZIP validation: size/count/ratio limits, ZIP Slip and symlink rejection, filename allow-list, magic-byte checks, UTF-8 text, unsafe SVG rejection, external URL rejection (only Google Fonts allowed), only `index.html` as HTML.
- Static code review: risky APIs (`eval`, `fetch`, `WebSocket`, `document.cookie`, `localStorage`, `window.open`, `window.top`, …) are reported as findings on the version for human review before approval.
- Quarantine: files live in the PRIVATE bucket under `quarantine/{version}/` and are only served via short-lived HMAC tokens. Approval copies them to `rt/{version}/` in the PUBLIC bucket. Original ZIPs stay private under `masters/`.
- Every render response carries CSP `sandbox allow-scripts` (opaque origin, no cookies/storage, no top-navigation, no popups, no forms), `connect-src 'none'`, nonce'd inline data, scripts only from `/api/rt/`, `frame-ancestors` = app origin; iframe also uses `sandbox="allow-scripts"`. Applies to catalog demos, Studio, editor previews and published invitations.
- The template receives only display data. Parent validates `event.source` and `event.origin === "null"`, allow-lists action names, and performs requests itself. Map links are restricted to Google Maps/Waze.
- Production: set `RUNTIME_ORIGIN` to a separate hostname for defence in depth.
- Browser-delivered code and images can always be copied; this platform does not claim otherwise.

## Application
- Google OIDC: authorization code + PKCE, one-use state bound to Secure HttpOnly cookie, strict JWT signature/claims verification against Google JWKS. Google account identity uses stable subject; legacy email collisions are not linked automatically. Real Google callback testing pending.
- Passwords: PBKDF2-HMAC-SHA256, 100k iterations, 16-byte salt, constant-time compare.
- Sessions: random 256-bit token, stored as SHA-256 hash, 30-day expiry, revocable (logout, password change revokes other sessions). Cookies `HttpOnly; Secure; SameSite=Lax`.
- CSRF: double-submit token (`ri_csrf` cookie + `x-csrf-token` header) checked on every authenticated mutation.
- Authorization: every invitation/guest query is scoped by `owner_id`; admin routes require `superadmin`; package→collection entitlement enforced server-side on create, theme change and publish.
- SQL: prepared statements only. Money: integer Rupiah. Promotion allocation: single atomic `INSERT … SELECT … WHERE used + active_reservations < quota`.
- Rate limiting: Workers Rate Limiting binding on auth, RSVP and wishes (fails closed if unavailable); failed-login lockout (10 per 15 min per email) via audit log.
- Uploads: magic-byte validation, size limits (4 MB photo, 8 MB MP3), package gallery/storage/music limits.
- Headers: `X-Frame-Options: DENY`, CSP `default-src 'none'` on API JSON, `nosniff`, strict referrer policy.
- Audit log: registrations, failed logins, imports/rejections, approvals, theme changes, complimentary grants, publish/delete.
- Runtime signing key: 32 random bytes encoded as 64 hex characters in Worker secrets; missing/invalid key cannot validate preview tokens.
- DOKU: sandbox-only, disabled by default. Signed checkout and signed notification paths are implemented; production reconciliation/refunds and actual sandbox verification pending.
- Bot protection: Cloudflare Turnstile is not yet wired (recommended before launch on register/RSVP).

## Review before public launch
See [production readiness](PRODUCTION_READINESS.md). Existing administrator assignments from the old registration flow require manual review; migration 0003 revokes their sessions and removes the role. Email verification/recovery and payment reconciliation remain launch gates. See pass 2 below for draft media, display schema and publication access changes.

## Security hardening pass 2 (staging candidate)
- Migration 0005 backfills unset gallery limits (6/12/20), storage (32/64/96 MB), and 180-day validity, adds a pending order trigger and a private snapshot pointer. These are provisional operational defaults; confirm product quotas before release. Existing explicit values and prices are unchanged.
- Upload and guest creation require active entitlement. Uploads use bounded streaming, private R2 and atomic per-invitation byte/image/audio quotas. The gateway serves customer media only to its owner, a scoped 30-minute preview token, or if it is referenced by the active published snapshot. Legacy public objects are read only through that authorization path; R2 bucket direct access must be disabled and old objects migrated/removed by the operator.
- Customer data is projected to the documented display schema; media references must match invitation ownership and kind. No arbitrary extra account fields reach the runtime. Newly published snapshots have unique keys and conditional D1 updates. No shared-cache HTML/media: deletion, unpublication, expiry and revoked entitlements checked at request time. This deliberately trades some read cost for privacy; benchmark before optimizing.
- The template bridge uses a per-frame nonce and transferred MessagePort; a navigated iframe cannot receive future private data through wildcard window messages. Imported scripts remain trusted administrator-reviewed content, not an unrestricted untrusted-code execution feature.
- RSVP/wishes check published snapshot switches, reject invalid provided guest token, cap anonymous RSVP/wish storage, and return no public wishes when unpublished. Guest limits enforced atomically; CSV formula prefixes including whitespace guarded.
- Remaining launch gates: real staging E2E, Google callback, password verification/recovery and admin MFA, Turnstile, external origin routing, actual merchant sandbox & production DOKU, payment reconciliation/refunds, coupons/commission ledger, QR admission, media replacement/deletion/reconciliation and retention job, backup/restore, dependency/secret audit and load/cost measurement. No claim of production security or readiness.
