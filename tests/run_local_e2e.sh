#!/usr/bin/env bash
# Only for disposable CI checkout/local data. Never target live Cloudflare.
set -euo pipefail
umask 077
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$ROOT"
export RYNE_TEST_ADMIN_EMAIL="ci-admin@example.test"
export RYNE_TEST_ADMIN_PASSWORD=$(python -c 'import secrets;print(secrets.token_hex(20))')
export ADMIN_EMAIL="$RYNE_TEST_ADMIN_EMAIL" ADMIN_PASSWORD="$RYNE_TEST_ADMIN_PASSWORD"
export API="http://localhost:8787" SEED_APPROVE_REVIEWED=1
TMP=$(mktemp -d)
PID=""
cleanup() {
  if [[ -n "$PID" ]]; then kill "$PID" 2>/dev/null || true; fi
  rm -f "$ROOT/worker/.dev.vars" "$ROOT/worker/.ci-fixture.sql"
  if [[ -f "$TMP/wrangler.toml" ]]; then cp "$TMP/wrangler.toml" "$ROOT/worker/wrangler.toml"; fi
  rm -rf "$TMP"
}
# Refuse to overwrite an existing developer config.
[[ "${CI:-}" == "true" ]] || { echo "Run in disposable CI checkout only"; exit 1; }
[[ ! -e worker/.dev.vars ]] || { echo "Existing .dev.vars; use a disposable checkout"; exit 1; }
cp worker/wrangler.toml "$TMP/wrangler.toml"
trap cleanup EXIT
python - <<'PY'
import os, pathlib, secrets, hashlib, base64
p=pathlib.Path("worker/.dev.vars")
p.write_text("PUBLIC_ORIGIN=http://localhost:8787\nRUNTIME_ORIGIN=http://localhost:8787\nDOKU_SANDBOX_ENABLED=false\nRUNTIME_SIGNING_KEY="+secrets.token_hex(32)+"\n")
salt=secrets.token_bytes(16)
pw=os.environ["RYNE_TEST_ADMIN_PASSWORD"].encode()
h="pbkdf2_sha256$100000$"+base64.b64encode(salt).decode()+"$"+base64.b64encode(hashlib.pbkdf2_hmac("sha256",pw,salt,100000)).decode()
pathlib.Path("worker/.ci-fixture.sql").write_text("INSERT INTO users(id,email,name,password_hash,role,created_at) VALUES('ci-admin','ci-admin@example.test','CI admin','"+h+"','superadmin','2026-01-01');")
PY
cd worker
# Local ID only, not a real Cloudflare database. Wrangler state is isolated in TMP.
sed -i 's/REPLACE_WITH_D1_DATABASE_ID/00000000-0000-4000-8000-000000000001/' wrangler.toml
npx --no-install wrangler d1 migrations apply DB --local --persist-to "$TMP/state"
npx --no-install wrangler d1 execute DB --local --persist-to "$TMP/state" --file .ci-fixture.sql
rm .ci-fixture.sql
npx --no-install wrangler dev --local --persist-to "$TMP/state" --port 8787 > "$TMP/worker.log" 2>&1 &
PID=$!
for _ in $(seq 1 180); do
  if curl -fsS "$API/api/health" >/dev/null 2>&1; then break; fi
  if ! kill -0 "$PID" 2>/dev/null; then tail -50 "$TMP/worker.log"; exit 1; fi
  sleep 2
done
curl -fsS "$API/api/health" >/dev/null || { tail -50 "$TMP/worker.log"; exit 1; }
cd "$ROOT"
bash templates/tools/seed-templates.sh
export RYNE_LOCAL_FIXTURE_STATE="$TMP/state"
python tests/operations_regression.py
python tests/test_worker_e2e.py "$API"
