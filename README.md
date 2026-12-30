# RyneInvite v2
React/Vite storefront and customer/admin dashboard; Rust Cloudflare Worker; D1 and R2. One purchase gives one invitation. Templates and theme assets are managed independently from customer content.

- [Production readiness, audit and remaining gates](docs/PRODUCTION_READINESS.md)
- [Setup and Google OAuth / DOKU sandbox](docs/DEPLOYMENT.md)
- [Template contract](docs/TEMPLATE_CONTRACT.md)
- [Theme asset pack](docs/THEME_PACK.md)
- [Current security notes](docs/SECURITY.md)

## Local development
Use the documented versions from the lockfiles; build frontend before starting the Worker.
```sh
cd frontend
yarn install --frozen-lockfile
yarn tsc --noEmit
yarn build
cd ../worker
npm ci
cargo install worker-build --locked
cp .dev.vars.example .dev.vars
# Set a random RUNTIME_SIGNING_KEY and actual development options privately.
npx wrangler d1 migrations apply ryneinvite --local
npx wrangler dev --local --port 8787
```
Do not use production D1 or real merchant credentials in local tests. The CI workflow is validation only, not deployment.
