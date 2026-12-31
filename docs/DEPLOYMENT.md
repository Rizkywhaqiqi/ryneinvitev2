# Deployment setup (staging first)

The repository is public. Never paste Google/DOKU secrets into code, frontend environment variables, GitHub, screenshots or chat. Use Worker secrets and keep staging and production separate.

## 1. Cloudflare

Use the dedicated RyneInvite account. Provision separate staging D1 and R2 resources, update the Worker configuration with their actual IDs/bucket names and a unique Worker name. The checked-in values are placeholders. The initial public HTTPS URL can be the actual Cloudflare `workers.dev` URL; a purchased domain is not required to begin staging. Set `PUBLIC_ORIGIN` and `RUNTIME_ORIGIN` to the real staging origins (no trailing path). For production place template runtime on a separate origin and test iframe CSP and routes there. Do not copy staging secrets or databases to production.

Build frontend from its lockfile. Run CI and apply the migrations ONLY to an isolated local or staging D1 first. Migration 0003 demotes all legacy admins and revokes their existing sessions because their assignment was based on an unverified email; no invitations or customer accounts are deleted.

Generate a unique 32-byte signing key, encode as 64 hexadecimal characters, and set with `npx wrangler secret put RUNTIME_SIGNING_KEY`. Use an actual random secret, not the example. Set bindings and rate limiting, then test preview and auth. Never allow a missing signing key in production.

## 2. Google OAuth

In Google Cloud Console create a Web Application OAuth client for staging, then add only the exact callback:
- Local development: `http://localhost:8787/api/auth/google/callback`.
- Deployed staging: `https://<actual-worker-host>/api/auth/google/callback` (replace placeholder with the real URL).
- Later: the same path on the actual production HTTPS origin, with a separate OAuth client.

The backend redirects Google authorization; no JS origin is needed for this flow. Configure consent screen and test users if the app is in Testing mode. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` via `wrangler secret put` (or local untracked .dev.vars). The Google login button only appears when provider config is recognized. Do not enable Google login when the callback URL is still a guess.

Callback checks state, cookie, PKCE, nonce, JWT RS256 signature and issuer/audience/expiry/verified email; Google `sub` identifies an account. New Google accounts get customer role and a unique referral code. Existing password accounts are not auto-linked by email. Linking/recovery needs a separately reviewed, proof-of-ownership process.

Administrator setup: sign in with a verified Google account while staging is restricted; inspect its identity and account ID directly in trusted D1 console. Only the authorized database operator may approve the account, e.g. using an exact user ID confirmed against its Google subject:

```sql
SELECT u.id,u.email,u.role,a.subject FROM users u JOIN auth_identities a ON a.user_id=u.id WHERE a.provider='google';
-- After personally verifying the intended ID and subject, replace placeholders:
UPDATE users SET role='superadmin'
WHERE id='<verified_user_id>' AND EXISTS (
  SELECT 1 FROM auth_identities a WHERE a.user_id=users.id
  AND provider='google' AND subject='<verified_google_subject>'
);
```

Audit existing account history and admin changes before applying migration to any live data. Legacy email collisions require manual remediation; do not delete accounts to bypass them.

## 3. DOKU sandbox (DO NOT enable production)

Provider code is deliberately sandbox-only. Put sandbox Client ID and Secret Key in Worker secrets (`DOKU_CLIENT_ID`, `DOKU_SECRET_KEY`). Leave `DOKU_ENV=sandbox`. On the dedicated test deployment only, and after binding D1/R2 correctly, set `DOKU_SANDBOX_ENABLED=true` and configure DOKU merchant notification URL to the exact public HTTPS `/api/payments/doku/notification` endpoint. Checkout callback returns to `/dashboard/riwayat`; it is NOT proof of payment.

Checkout uses a single persisted request ID, signs exact request bytes and verifies the response. SUCCESS notifications are verified using the DOKU signature, timestamp, invoice, original request ID, and amount. D1 triggers activate the entitlement and consume the launch slot once. Failed Checkout channel attempts are ignored. Ambiguous and pending Checkout attempts hold their promotion slot until a trusted reconciliation process releases it; do NOT release based on the browser or clock alone.

Before considering production: actual sandbox Checkout (including merchant QRIS), notification retry, mismatched/invalid signatures, delayed success, duplicate notifications, no entitlement on failed payment, no overbooking, reconciliation after timeout, refund and reversal tests. Implement provider status polling/reconciliation and explicit expiry release, commission/refund logic and operational review. Disabled by default; no live payments or automatic deployment in this branch.

Official docs:
- https://developers.google.com/identity/openid-connect/openid-connect
- https://developers.doku.com/accept-payments/doku-checkout/integration-guide/backend-integration
- https://developers.doku.com/get-started-with-doku-api/notification/best-practice
- https://developers.cloudflare.com/workers/configuration/secrets/

## 4. Initial template product catalog

D1 schema/seed establishes categories and packages but does not populate the catalog assets. Build the built-in packages from the repository, not from Emergent-specific paths:

```sh
python -m pip install 'Pillow>=11,<14'
python templates/tools/build.py
python tests/test_template_packs.py
```

This produces three master ZIPs in `templates/dist/masters/` and nine theme asset ZIPs in `templates/dist/themes/`. These files are for admin, not customer downloads. In the staging Studio, import a master, inspect the validation report and preview it, approve it, then import and publish its themes. Repeat for the remaining masters. Verify each published template on phone/desktop. The local-only seed script requires an explicitly approved development admin and review opt-in; it never creates an admin by registering an email. Do not run it on production.


## 5. Dedicated RyneInvite staging deployment

The staging infrastructure has been provisioned in the dedicated Ryneproject Cloudflare account. The separate `worker/wrangler.staging.toml` binds the staging database (DB) and two private R2 buckets (PRIVATE and PUBLIC). The liveness endpoint is `/api/health`. The intended staging hostname is `https://ryneinvite-staging.ryneproject.workers.dev`; it is not a functional URL until the Worker has actually been deployed.

The GitHub Actions workflow **Deploy RyneInvite staging** uses only main, after a successful Verify RyneInvite push run, or via an explicit manual dispatch from main. It builds the Rust Worker and React assets, dry-runs the package, applies D1 migrations to staging only, deploys, and runs HTTP smoke checks. No production resource or payment credentials are used. Deployments are serialized; stale main revisions are rejected.

One-time configuration in GitHub Settings → Environments → staging:
- `CLOUDFLARE_API_TOKEN`: scoped to the Ryneproject account only. Allow the required Workers Scripts edit, D1 edit, R2 bucket read (for provisioning/binding checks), and account read permissions; verify against the actual Wrangler authorization errors. Never use a global API key.
- `RYNE_STAGING_SIGNING_KEY`: a distinct random 32-byte (64 hexadecimal character) value generated locally with `openssl rand -hex 32`. Use GitHub's secret input, never chat or source code. Keep the same value across ordinary deployments.

Cloudflare Workers Static Assets serves the React build. The photo optimizer uses client-side canvas WebP compression and enforces a 1 MiB cap; the Rust endpoint independently enforces the same cap. Admin ZIP files and original master assets keep their existing validation and are not recompressed. Uploads still pass through the Worker to private R2: presigned direct PUT is not active. Only roll it out after reservation, expiry, replay/overwrite protections, CORS and real-bucket tests are in place. Do not expose either bucket with r2.dev.

The database initially has no catalog entries until the reviewed master/theme packages are imported via the admin Studio; this is intentional. Google sign-in, administrator bootstrap, and DOKU sandbox tests are separate steps. For testing paid features before DOKU, use the authorized admin grant flow rather than faking payment success. The staging URL is public: use fictional customer and guest data only. Do not sell using this endpoint.

### Manual staging acceptance checklist
- Homepage, package prices and categories render; catalogue populates after master/theme import.
- Register/login and log out; normal users cannot access admin routes.
- Essential cannot access premium templates; each entitlement yields one invitation.
- Grant a test entitlement from a verified superadmin; create draft, edit, save, and refresh.
- Upload JPG/PNG/WebP; verify output is WebP <= 1 MiB with transparency preserved. Rejected or unreferenced images stay private.
- Preview and publish; share link and repeat guest opens; RSVP and wishes; unpublish revokes access.
- Verify mobile/desktop and reduced motion.
- Verify DOKU disabled until sandbox credentials and notification URL are installed; real payment remains disabled.
- Measure CPU and request/error counts for login, template import, media and public invitations before relying on Workers Free.


## Shared music library

Migration 0007 registers the four original staging preview tracks already stored under
`themes/preview-music/` in the public R2 bucket. Before a first production deployment,
copy these four immutable MP3 objects from staging R2 to the corresponding production
public bucket using the same object keys. The music catalog is shared by all packages.
Only Superadmin may add a commercially authorized MP3 (maximum 8 MiB); existing personal
music upload entitlement and quotas are unchanged. Changing the Studio's default music
affects preview and new invitations only. Saved/published invitations retain the original
track URL; a customer must save and republish to apply their own change.
