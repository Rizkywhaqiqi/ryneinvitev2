#!/usr/bin/env bash
# Imports built master + theme ZIPs through the real Superadmin API (validation, quarantine, approval, publish).
# Usage: API=http://127.0.0.1:8787 ADMIN_EMAIL=... ADMIN_PASSWORD=... bash seed-templates.sh
set -euo pipefail
API=${API:?set API}
DIST=/app/templates/dist
JAR=$(mktemp)
login() {
  curl -s -c "$JAR" -X POST "$API/api/auth/login" -H 'content-type: application/json' -d "{\"email\":\"$ADMIN_EMAIL\",\"password\":\"$ADMIN_PASSWORD\"}" > /tmp/login.json
  if ! grep -q csrf /tmp/login.json; then
    curl -s -c "$JAR" -X POST "$API/api/auth/register" -H 'content-type: application/json' -d "{\"email\":\"$ADMIN_EMAIL\",\"password\":\"$ADMIN_PASSWORD\",\"name\":\"Superadmin\"}" > /tmp/login.json
  fi
  CSRF=$(python3 -c "import json;print(json.load(open('/tmp/login.json'))['csrf'])")
}
login
H=(-b "$JAR" -H "x-csrf-token: $CSRF")
for z in "$DIST"/masters/*.zip; do
  R=$(curl -s "${H[@]}" -X POST "$API/api/admin/templates/import" -H 'content-type: application/zip' --data-binary @"$z")
  echo "master $(basename "$z"): $R"
  VID=$(echo "$R" | python3 -c "import sys,json;print(json.load(sys.stdin).get('version_id',''))")
  [ -n "$VID" ] && curl -s "${H[@]}" -X POST "$API/api/admin/versions/$VID/approve" && echo
done
TPL=$(curl -s "${H[@]}" "$API/api/admin/templates")
for z in "$DIST"/themes/*.zip; do
  MID=$(basename "$z" | sed 's/__.*//')
  TID=$(echo "$TPL" | python3 -c "import sys,json;print([t['id'] for t in json.load(sys.stdin)['templates'] if t['slug']=='$MID'][0])")
  R=$(curl -s "${H[@]}" -X POST "$API/api/admin/templates/$TID/themes/import" -H 'content-type: application/zip' --data-binary @"$z")
  echo "theme $(basename "$z"): $(echo "$R" | head -c 160)"
  THID=$(echo "$R" | python3 -c "import sys,json;print(json.load(sys.stdin).get('theme_id',''))")
  [ -n "$THID" ] && curl -s "${H[@]}" -X POST "$API/api/admin/themes/$THID/publish" && echo
done
