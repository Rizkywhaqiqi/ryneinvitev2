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
