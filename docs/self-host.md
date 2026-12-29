# Self-host Bnuy Pay

Run Bnuy Pay on any Linux server with Docker Compose. Point your domain at the server and terminate HTTPS with your existing reverse proxy.

## Quick start

Create a `compose.yaml` file:

```yaml
services:
  pay:
    image: ghcr.io/nastyaone/bnuypay:1
    restart: unless-stopped
    stop_grace_period: 35s
    environment:
      ORIGIN: ${ORIGIN:?Set your public HTTPS origin in .env}
      BETTER_AUTH_SECRET: ${BETTER_AUTH_SECRET:?Set BETTER_AUTH_SECRET in .env}
      SIGNUPS_ENABLED: ${SIGNUPS_ENABLED:-false}
      # PAYMENT_FOOTER_ENABLED: "false"
      # ADDRESS_HEADER: X-Real-IP
      # TRUST_CLOUDFLARE: "true"
    ports:
      - "127.0.0.1:${PORT:-3000}:3000"
    volumes:
      - data:/data
    cap_drop: [ALL]
    security_opt: [no-new-privileges:true]
    init: true

volumes:
  data:
```

Create a private `.env` file in the same directory:

```sh
cat > .env <<EOF
ORIGIN=https://pay.example.com
BETTER_AUTH_SECRET=$(openssl rand -hex 48)
SIGNUPS_ENABLED=false
EOF
chmod 600 .env
```

Start the container and create your admin account:

```sh
docker compose up -d --wait
docker compose exec pay bnuy owner myusername
```

Use your own HTTPS origin without a trailing slash. Keep the same `ORIGIN` and `BETTER_AUTH_SECRET` across upgrades so passkeys and active sessions stay valid.

Forward your domain to `127.0.0.1:3000` (or the host port set in `PORT`). Keep one app container per SQLite database. If you trust a client-IP header, set `ADDRESS_HEADER` to the header your proxy overwrites and expose the app port only to the proxy. Set `TRUST_CLOUDFLARE=true` only when every request arrives through Cloudflare.

Signups start closed. `bnuy owner` prompts for a password inside the container and creates the first admin. On an existing instance with no admin, run `docker compose exec pay bnuy owner --promote myusername` to grant an active user admin access. Sign in at `/login` and open **Admin → Self-hosting**.

## Choose a homepage

Publish a payment page, then select it under **Admin → Self-hosting → Homepage** and click **Save homepage**. Visitors can pay directly at `/`, while the page keeps its original share link. Select **Bnuy Pay landing page** to restore the default. If the selected page is unpublished or its owner is suspended, `/` falls back to the default landing page until the page becomes public again. Deleting the selected page resets the setting.

## Configuration and health checks

- Set `SIGNUPS_ENABLED=true` to accept registrations at `/signup`.
- To protect signup and password login with Cloudflare Turnstile, register your hostname and set `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, and `TURNSTILE_ENABLED=true`. Both keys are required when enabled.
- Set `GITHUB_LINK_ENABLED=false` to hide the GitHub icon in the landing page footer.
- Set `PAYMENT_FOOTER_ENABLED=false` to hide the Bnuy Pay link and icon at the bottom of every payment page, including a payment page used as your homepage.
- To load the session secret from a Docker secret instead of an environment variable, mount the secret file and set `BETTER_AUTH_SECRET_FILE`.
- Apply environment changes with `docker compose up -d --wait`. Test sign-in on your public domain. You can add a passkey on the Account page.

`GET /api/health` reports readiness after startup migrations and a SQLite check, and works as an uptime probe. Run the built-in diagnostics from the container:

```sh
docker compose exec pay bnuy doctor
```

`bnuy doctor` checks local readiness, public HTTPS, the login route, and all on-chain providers. Pass `--local` (`docker compose exec pay bnuy doctor --local`) before your domain or reverse proxy is ready. Lightning and private wallet proof services depend on the receiver's setup.

## Back up, restore, and upgrade

SQLite lives in the `data` volume at `/data/bnuy.sqlite`.

### Back up

Take a consistent, verified SQLite snapshot while Bnuy Pay is running:

```sh
docker compose exec -T pay bnuy backup > bnuy-backup.sqlite
```

`bnuy backup` runs `VACUUM INTO` and checks SQLite integrity before streaming the file to stdout. Save your `.env` (`ORIGIN` and `BETTER_AUTH_SECRET`) alongside the database snapshot. Backups contain session secrets, credentials, and payment history; encrypt copies stored off the server.

### Upgrade

Back up first, pull the new image, and recreate the container:

```sh
docker compose exec -T pay bnuy backup > bnuy-backup.sqlite
docker compose pull
docker compose up -d --wait
```

The tag `ghcr.io/nastyaone/bnuypay:1` follows `1.x` releases. Pin an exact release tag (such as `ghcr.io/nastyaone/bnuypay:1.1.2`) if you prefer to upgrade manually by version. If an upgrade fails, inspect `docker compose logs --tail 50 pay`.

### Restore

Restore into a fresh volume with your original `ORIGIN`, `BETTER_AUTH_SECRET`, and the matching image version:

```sh
docker compose run --rm -T pay bnuy restore < bnuy-backup.sqlite
docker compose up -d --wait
```

`bnuy restore` verifies SQLite integrity and schema and refuses to overwrite an existing database. Rolling back to an earlier snapshot also rolls back payment history written after that snapshot; check affected payments in your receiving wallets before reopening the instance.

## Build from source

From a git checkout:

```sh
cp .env.example .env
# Set ORIGIN and BETTER_AUTH_SECRET in .env
docker compose up -d --build --wait
docker compose exec pay bnuy owner myusername
```

CI checks pull requests and `main` without pushing images. Version tags build and scan the image, run the Docker lifecycle smoke test, publish the image to GHCR, and create a GitHub release.

## Payment privacy

Public pages expose receiving addresses. RPC providers and block explorers can see the addresses or transactions you check. Override their URLs in `.env` (see `.env.example`) to use your own nodes. CoinGecko supplies price estimates. Lightning confirmation depends on the receiver's provider. Verify receipt in your wallet before delivering goods.

## Upgrading payment verification

Back up SQLite and the session secret together before the first start. Test the upgrade on a copy with outbound requests disabled. The migration runs on startup. To roll back, restore the matching pre-upgrade backup and app version. A backup may contain old credentials, payment notes, and Lightning settlement secrets. Encrypt it, restrict access to the operator, and set a deletion date.

- New drafts expire after 24 hours. Unpublishing reserves a published name indefinitely. Releasing it or deleting it through moderation permanently retires the page and its Lightning address.
- The migration reserves live names, legacy drafts containing wallets, and names found in payment records. Conflicting owner records take a page offline and block republication. Investigate these with `SELECT slug FROM published_names WHERE owner = '';`. Historical names without surviving records cannot be recovered automatically. Check older backups before reopening registration.
- Old checkout tabs need a reload. Check the wallet first if a payment may already have been sent. Pending legacy Lightning invoices and historical settlements without a matching payment hash go to review. Verified legacy preimages are replaced with payment hashes. Old backups may still contain the original values.
- Use the exact amount, network, and token contract shown. Solana requires a wallet that preserves the checkout reference. Static addresses cannot establish the sender's identity. Check ambiguous, partial, excess, or late payments directly in the receiving wallet. Dismissing a review removes it from the list without crediting it. Keep monitoring old destinations after switching wallets. Issued invoices and copied addresses can still receive funds.
- The server keeps checking eligible transfers after a payer closes the tab. The admin dashboard shows overdue checks and retries. Check provider connectivity if the wait keeps growing. Detections unresolved for 24 hours go to review. Fiat amounts are estimates from the original quote.
- To accept signed Monero proofs, set `MONERO_PROOF_URL` to a trusted private wallet RPC endpoint including `/json_rpc`. Restrict it to `check_tx_proof` and the app network. Use TLS across hosts. Never expose a wallet RPC service publicly. The proof includes the checkout ID as its message. With this setting empty, the app verifies a transaction-specific key locally. It never needs a seed phrase or spend key.

## Data handling and release checks

Disable request body, cookie, and query string logging at the proxy and in tracing tools. Status and proof requests use a checkout token in a POST body. Access expires 24 hours after the checkout deadline. The server stores notes for the recipient and omits them from Lightning invoice requests. Expired checkouts are deleted after one day. Confirmed history, unresolved reviews, transaction identifiers, Lightning payment hashes, and name reservations persist across restarts. Keep the database directory private. The app restricts SQLite files to the service user. Apply the same restrictions to exports and backup storage.

The Account page at `/dashboard/account` lists active sessions, optional passkeys, and recent activity. Password login works with or without a passkey. Changing a password closes other sessions. Each account keeps up to 50 security events. Login delays apply to repeated failures per username, alongside network limits. These limits are local to the app process.

CI runs on changes and weekly. It checks dependency advisories, rebuilds the patched base, and scans the final image for fixable high or critical findings. Protect the release tag pattern in the repository settings and restrict tag creation to release maintainers. A scheduled check does not update a running container. Pull the new image with `docker compose pull && docker compose up -d --wait`, or rebuild with `docker compose build --no-cache pay` to pick up base package fixes.
