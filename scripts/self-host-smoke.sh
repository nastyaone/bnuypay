#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
image=${1:?Supply a locally built release image}
temp=$(mktemp -d)
source_project="bnuy-smoke-$$"
restore_project="$source_project-restore"
upgrade_image="$source_project:1.2.3"
origin=https://pay.example.test

cleanup() {
  local env_file
  for project in "$source_project" "$restore_project"; do
    [[ -f "$temp/$project/compose.yaml" ]] || continue
    env_file=.env
    if [[ ! -f "$temp/$project/.env" ]]; then env_file=.env.example; fi
    (cd -- "$temp/$project" && COMPOSE_PROJECT_NAME="$project" \
      docker compose --env-file "$env_file" down --volumes -t 2) >&2 || true
  done
  docker image rm "$upgrade_image" >/dev/null 2>&1 || true
  rm -rf -- "$temp"
}
trap cleanup EXIT

bash "$root/scripts/self-host-bundle.sh" "$image" "$temp/release.tar.gz"
for project in "$source_project" "$restore_project"; do
  mkdir -- "$temp/$project"
  tar -xzf "$temp/release.tar.gz" -C "$temp/$project" --strip-components=1
  printf '\nPORT=0\n' >> "$temp/$project/.env.example"
done

cd -- "$temp/$source_project"
export COMPOSE_PROJECT_NAME=$source_project
./bnuy init "$origin"
printf '\nADDRESS_HEADER=X-Real-IP\nPAYMENT_FOOTER_ENABLED=false\n' >> .env
if empty_backup_error=$(./bnuy backup "" 2>&1) || [[ $empty_backup_error != "Specify a backup directory." ]]; then
  echo "Backup did not reject an empty destination" >&2
  exit 1
fi
docker compose up -d --wait --wait-timeout 60
./bnuy doctor --local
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
printf '%s\n' "$password" | ./bnuy owner owner
if ./bnuy owner --promote owner; then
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

./bnuy backup "$temp/online-backup"
if ./bnuy restore "$temp/online-backup"; then
  echo "Restore overwrote an existing instance" >&2
  exit 1
fi
docker tag "$image" "$upgrade_image"
./bnuy upgrade "$upgrade_image" "$temp/pre-upgrade"
binding=$(docker compose port pay 3000)
url="http://localhost:${binding##*:}"
proxy -fsS -b "$temp/cookies" "$url/admin/self-host" | grep "Self-hosting" >/dev/null

cd -- "$temp/$restore_project"
export COMPOSE_PROJECT_NAME=$restore_project
cp -- "$temp/online-backup/SHA256SUMS" "$temp/valid-checksums"
printf 'invalid checksum\n' >> "$temp/online-backup/SHA256SUMS"
if ./bnuy restore "$temp/online-backup"; then
  echo "Restore accepted an invalid backup" >&2
  exit 1
fi
mv -- "$temp/valid-checksums" "$temp/online-backup/SHA256SUMS"
./bnuy restore "$temp/online-backup"
./bnuy doctor --local
binding=$(docker compose port pay 3000)
url="http://localhost:${binding##*:}"
proxy -fsS -b "$temp/cookies" "$url/admin/self-host" | grep "Self-hosting" >/dev/null
proxy -fsS "$url/" | grep "Smoke Test Payments" >/dev/null
echo "Self-host lifecycle smoke test passed."
