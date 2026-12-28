#!/bin/bash
set -eu
tmp=$(mktemp -d)
NODE_ENV=development SIGNUPS_ENABLED=true TURNSTILE_ENABLED=false BTC_API_URL=http://127.0.0.1:5185 ORIGIN=http://localhost:5174 DB_PATH="$tmp/flow.sqlite" bun --bun node_modules/vite/bin/vite.js --port 5174 --strictPort --bypass-lock >"$tmp/dev.log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
echo "$tmp"
for i in {1..60};do if curl -sf http://localhost:5174/api/available?slug=felix;then break;fi;kill -0 "$server";sleep 1;done
bun scripts/expiry.ts "$tmp/flow.sqlite" http://localhost:5174
node scripts/flow.mjs
node scripts/gallery.mjs
