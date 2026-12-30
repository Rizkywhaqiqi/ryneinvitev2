# Security notes

## Template runtime isolation
- Uploads only by `superadmin` sessions (role from `SUPERADMIN_EMAILS` at registration; never seeded with a password).
- ZIP validation: size/count/ratio limits, ZIP Slip and symlink rejection, filename allow-list, magic-byte checks, UTF-8 text, unsafe SVG rejection, external URL rejection (only Google Fonts allowed), only `index.html` as HTML.
- Static code review: risky APIs (`eval`, `fetch`, `WebSocket`, `document.cookie`, `localStorage`, `window.open`, `window.top`, …) are reported as findings on the version for human review before approval.
- Quarantine: files live in the PRIVATE bucket under `quarantine/{version}/` and are only served via short-lived HMAC tokens. Approval copies them to `rt/{version}/` in the PUBLIC bucket. Original ZIPs stay private under `masters/`.
- Every render response carries CSP `sandbox allow-scripts` (opaque origin, no cookies/storage, no top-navigation, no popups, no forms), `connect-src 'none'`, nonce'd inline data, scripts only from `/api/rt/`, `frame-ancestors` = app origin; iframe also uses `sandbox="allow-scripts"`. Applies to catalog demos, Studio, editor previews and published invitations.
- The template receives only display data. Parent validates `event.source` and `event.origin === "null"`, allow-lists action names, and performs requests itself. Map links are restricted to Google Maps/Waze.
- Production: set `RUNTIME_ORIGIN` to a separate hostname for defence in depth.
- Browser-delivered code and images can always be copied; this platform does not claim otherwise.

## Application
- Passwords: PBKDF2-HMAC-SHA256, 100k iterations, 16-byte salt, constant-time compare.
- Sessions: random 256-bit token, stored as SHA-256 hash, 30-day expiry, revocable (logout, password change revokes other sessions). Cookies `HttpOnly; Secure; SameSite=Lax`.
- CSRF: double-submit token (`ri_csrf` cookie + `x-csrf-token` header) checked on every authenticated mutation.
- Authorization: every invitation/guest query is scoped by `owner_id`; admin routes require `superadmin`; package→collection entitlement enforced server-side on create, theme change and publish.
- SQL: prepared statements only. Money: integer Rupiah. Promotion allocation: single atomic `INSERT … SELECT … WHERE used + active_reservations < quota`.
- Rate limiting: Workers Rate Limiting binding on auth, RSVP and wishes; failed-login lockout (10 per 15 min per email) via audit log.
- Uploads: magic-byte validation, size limits (4 MB photo, 8 MB MP3), package gallery/storage/music limits.
- Headers: `X-Frame-Options: DENY`, CSP `default-src 'none'` on API JSON, `nosniff`, strict referrer policy.
- Audit log: registrations, failed logins, imports/rejections, approvals, theme changes, complimentary grants, publish/delete.
- Bot protection: Cloudflare Turnstile is not yet wired (recommended before launch on register/RSVP).
