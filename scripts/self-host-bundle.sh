#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
image=${1:?Supply the release image reference}
archive=${2:?Supply the archive path}
[[ $image =~ ^[a-zA-Z0-9._:/@-]+$ ]] || exit 1
temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT
bundle="$temp/bnuypay-self-host"
mkdir -- "$bundle"

awk -v image="$image" '
  /^    build: \.$/ { next }
  /^    image: / { print "    image: ${BNUY_IMAGE:-" image "}"; next }
  { sub(/SIGNUPS_ENABLED:-true/, "SIGNUPS_ENABLED:-false"); print }
' "$root/compose.yaml" > "$bundle/compose.yaml"
cat > "$bundle/.env.example" <<'EOF'
ORIGIN=https://pay.example.com
BETTER_AUTH_SECRET=
SIGNUPS_ENABLED=false

# Local port used by your reverse proxy.
# PORT=3000
# Hide the Bnuy Pay footer on payment pages.
# PAYMENT_FOOTER_ENABLED=false
EOF
install -m 755 "$root/ops/bnuy" "$bundle/bnuy"
cp -- "$root/ops/database.ts" "$root/docs/self-host.md" "$bundle/"
tar -czf "$archive" -C "$temp" bnuypay-self-host
