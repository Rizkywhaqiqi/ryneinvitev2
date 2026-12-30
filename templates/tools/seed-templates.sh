#!/usr/bin/env bash
# Local disposable DB only; configure an explicitly authorized development admin first.
# Review the built-in archives before opting into their approval and publication.
set -euo pipefail
umask 077
API=${API:-http://localhost:8787}
if [[ ! "$API" =~ ^http://(localhost|127\.0\.0\.1):[0-9]+$ ]]; then
  echo "For safety this seed script accepts only a disposable local Worker. Import staging packs manually in Studio." >&2
  exit 1
fi
: "${ADMIN_EMAIL:?Set the local test admin email}"
: "${ADMIN_PASSWORD:?Set the local test admin password privately}"
[[ "${SEED_APPROVE_REVIEWED:-}" == "1" ]] || { echo "Review the generated archives, then set SEED_APPROVE_REVIEWED=1 to approve and publish in local testing." >&2; exit 1; }
export ADMIN_EMAIL ADMIN_PASSWORD
DIST="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/dist"
shopt -s nullglob
masters=("$DIST"/masters/*.zip)
themes=("$DIST"/themes/*.zip)
[[ ${#masters[@]} -gt 0 && ${#themes[@]} -gt 0 ]] || { echo "Run python templates/tools/build.py first." >&2; exit 1; }
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
JAR="$TMP/cookies"
# Credentials only via stdin; no auto-register, no printed tokens.
python3 -c 'import json,os; print(json.dumps({"email":os.environ["ADMIN_EMAIL"],"password":os.environ["ADMIN_PASSWORD"]}))' |
  curl --fail --silent --show-error -c "$JAR" -X POST "$API/api/auth/login" -H 'content-type: application/json' --data-binary @- > "$TMP/login.json"
unset ADMIN_PASSWORD
CSRF=$(python3 -c 'import json,sys; v=json.load(open(sys.argv[1])); assert v["user"]["role"]=="superadmin","Explicit admin approval required"; print(v["csrf"])' "$TMP/login.json")
H=(-b "$JAR" -H "x-csrf-token: $CSRF")
for z in "${masters[@]}"; do
  R=$(curl --fail --silent --show-error "${H[@]}" -X POST "$API/api/admin/templates/import" -H 'content-type: application/zip' --data-binary @"$z")
  VID=$(printf '%s' "$R" | python3 -c 'import sys,json; print(json.load(sys.stdin)["version_id"])')
  curl --fail --silent --show-error "${H[@]}" -X POST "$API/api/admin/versions/$VID/approve" >/dev/null
  printf 'Master approved: %s\n' "$(basename "$z")"
done
TPL=$(curl --fail --silent --show-error "${H[@]}" "$API/api/admin/templates")
for z in "${themes[@]}"; do
  MID=$(basename "$z" | sed 's/__.*//')
  TID=$(printf '%s' "$TPL" | python3 -c 'import sys,json; print(next(t["id"] for t in json.load(sys.stdin)["templates"] if t["slug"]==sys.argv[1]))' "$MID")
  R=$(curl --fail --silent --show-error "${H[@]}" -X POST "$API/api/admin/templates/$TID/themes/import" -H 'content-type: application/zip' --data-binary @"$z")
  THID=$(printf '%s' "$R" | python3 -c 'import sys,json; print(json.load(sys.stdin)["theme_id"])')
  curl --fail --silent --show-error "${H[@]}" -X POST "$API/api/admin/themes/$THID/publish" >/dev/null
  printf 'Theme published: %s\n' "$(basename "$z")"
done
