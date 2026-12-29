#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
image=${1:?Supply a locally built release image}
temp=$(mktemp -d)
source_project="bnuy-smoke-$$"
restore_project="$source_project-restore"
origin=https://pay.example.test
secret=$(openssl rand -hex 48)

cleanup() {
  for project in "$source_project" "$restore_project"; do
    [[ -f "$temp/$project/compose.yaml" ]] || continue
    (cd -- "$temp/$project" && COMPOSE_PROJECT_NAME="$project" \
      docker compose down --volumes -t 2) >&2 || true
  done
  rm -rf -- "$temp"
}
trap cleanup EXIT

for project in "$source_project" "$restore_project"; do
  mkdir -- "$temp/$project"
  sed '/^    build: \.$/d' "$root/compose.yaml" > "$temp/$project/compose.yaml"
  cat > "$temp/$project/.env" <<EOF
BNUY_IMAGE=$image
ORIGIN=$origin
BETTER_AUTH_SECRET=$secret
SIGNUPS_ENABLED=false
ADDRESS_HEADER=X-Real-IP
PAYMENT_FOOTER_ENABLED=false
PORT=0
EOF
done

cd -- "$temp/$source_project"
export COMPOSE_PROJECT_NAME=$source_project
docker compose up -d --no-build --pull never --wait --wait-timeout 60
docker compose exec -T pay bnuy doctor --local
binding=$(docker compose port pay 3000)
url="http://localhost:${binding##*:}"
curl --fail --silent --show-error "$url/api/health" | grep '"ready":true' >/dev/null

proxy() {
  curl -H 'X-Real-IP: 127.0.0.1' "$@"
}

post() {
  local path=$1
  shift
  proxy --silent --show-error -H "Origin: $origin" -H 'Content-Type: application/json' "$url/api/$path" "$@"
}

password=$(openssl rand -hex 24)
credentials=$(printf '{"username":"owner","password":"%s","slug":"owner-page"}' "$password")
[[ $(post signup -w '%{http_code}' -o /dev/null --data "$credentials") == 403 ]]
printf '%s\n' "$password" | docker compose exec -T pay bnuy owner owner
if docker compose exec -T pay bnuy owner --promote owner; then
  echo "A second owner initialization was accepted" >&2
  exit 1
fi
post login -f -c "$temp/cookies" --data "$credentials" >/dev/null
proxy -fsS -b "$temp/cookies" "$url/admin/self-host" | grep "Self-hosting" >/dev/null
post claim -f -b "$temp/cookies" --data '{"slug":"owner-page"}' >/dev/null
homepage() {
  proxy -sS -H "Origin: $origin" -b "$temp/cookies" --data "homepage=$1" \
    -o /dev/null -w '%{http_code}' "$url/admin/self-host"
}
[[ $(homepage owner-page) == 400 ]]
version=$(docker compose exec -T pay bun -e '
  import { Database } from "bun:sqlite";
  using db = new Database(process.env.DB_PATH, { readonly: true });
  console.log(db.query("SELECT json_extract(profile, '\''$.version'\'') AS version FROM pages").get().version);
')
profile=$(printf '%s' "$version" | jq -Rs '{
  version: ., slug: "owner-page", name: "Smoke Test Payments", bio: "",
  theme: "Cloud", font: "Grotesk", layout: "Classic", shape: "Round",
  wallets: {BTC: "1BoatSLRHtKNngkdXEeobR76b53LETtpyT"}
}')
post publish -f -b "$temp/cookies" --data "$profile" >/dev/null
[[ $(homepage owner-page) == 200 ]]
for path in / /owner-page; do
  payment_html=$(proxy -fsS "$url$path")
  [[ $payment_html == *"Smoke Test Payments"* ]]
  if [[ $payment_html == *'class="powered'* ]]; then
    echo "Payment footer still visible at $path" >&2
    exit 1
  fi
done
[[ $(homepage '') == 200 ]]
proxy -fsS "$url/" | grep "One payment link for all your wallets" >/dev/null
[[ $(homepage owner-page) == 200 ]]

docker compose exec -T pay bnuy backup > "$temp/bnuy-backup.sqlite"
if docker compose exec -T pay bnuy restore < "$temp/bnuy-backup.sqlite"; then
  echo "Restore overwrote an existing database" >&2
  exit 1
fi

cd -- "$temp/$restore_project"
export COMPOSE_PROJECT_NAME=$restore_project
if printf 'not a sqlite file\n' | docker compose run --rm -T --pull never pay bnuy restore; then
  echo "Restore accepted a corrupted backup" >&2
  exit 1
fi
docker compose run --rm -T --pull never pay bnuy restore < "$temp/bnuy-backup.sqlite"
docker compose up -d --no-build --pull never --wait --wait-timeout 60
docker compose exec -T pay bnuy doctor --local
binding=$(docker compose port pay 3000)
url="http://localhost:${binding##*:}"
proxy -fsS -b "$temp/cookies" "$url/admin/self-host" | grep "Self-hosting" >/dev/null
proxy -fsS "$url/" | grep "Smoke Test Payments" >/dev/null
echo "Self-host lifecycle smoke test passed."
