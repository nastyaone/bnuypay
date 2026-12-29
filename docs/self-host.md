# Self-host Bnuy Pay

Use a Linux server with Docker Compose v2.30 or later. Point your domain at the server. These steps assume you run the reverse proxy on the same host.

## Start the app

In a fresh checkout, create a private configuration file and generate a session secret.

```sh
umask 077
sed "s/^BETTER_AUTH_SECRET=.*/BETTER_AUTH_SECRET=$(openssl rand -hex 48)/" .env.example > .env
```

Set `ORIGIN=https://pay.example.com` in `.env` with your own hostname. Omit the trailing slash. Changing the hostname later affects passkeys. Keep your secret across upgrades. Compose mounts it at `/run/secrets/auth_secret`.

```sh
docker compose up -d --build
docker compose logs --tail 30 pay
```

Compose listens on `127.0.0.1:3000`. Set `PORT` to change the host port. Keep one app container per database.

## Connect your domain

For Caddy, replace the domain below and reload Caddy. Set `ADDRESS_HEADER=X-Real-IP` in `.env` so rate limits apply to each visitor. Only trust this header when the proxy overwrites it and visitors cannot reach the container directly.

```caddyfile
pay.example.com {
    reverse_proxy 127.0.0.1:3000 {
        header_up X-Real-IP {remote_host}
    }
}
```

Keep `TRUST_CLOUDFLARE=false` unless every request arrives through a trusted Cloudflare proxy. Limit request rates and timeouts at the proxy. The app limits requests and concurrent work within one process.

## Control access

- The example enables signups. To keep the instance private, restrict access at the proxy while you create your account. Set `SIGNUPS_ENABLED=false` before opening access. Existing accounts can still log in.
- To protect signup and password login, register your hostname in Cloudflare Turnstile. Set `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` and `TURNSTILE_ENABLED=true`. The app requires both keys when enabled.
- Set `GITHUB_LINK_ENABLED=false` to hide the GitHub icon in the landing page footer.
- Apply changes with `docker compose up -d --pull never`. Test password sign-in on your public domain. You can also add a passkey on the Account page.

## Store and update

Compose keeps SQLite in the named volume `data` at `/data/bnuy.sqlite`. Back up the volume while the app is stopped or use SQLite's online backup API. Keep a separate backup of `.env`. Test restores before upgrading.

For a source install, pull the new code and run `docker compose up -d --build`. To use a published image instead, Compose defaults to `ghcr.io/nastyaone/bnuypay:1`. Set `BNUY_IMAGE` to pin an exact version (`1.0.0`), minor (`1.0`), major (`1`), or `latest`. Forks use their own owner and repository name.

```sh
docker compose pull pay
docker compose up -d --no-build --pull never
```

CI checks pull requests and `main` without pushing images. Pushing a semver tag such as `v1.0.0` runs all checks, publishes versioned tags (`1.0.0`, `1.0`, `1`, and `latest` for stable releases) to GHCR, and creates a GitHub Release. Pre-release tags such as `v1.1.0-rc.1` do not move `latest` or major/minor tags. The first package may be private; set its visibility to Public in GitHub Packages before sharing.

## Payment privacy

Public pages expose receiving addresses. RPC providers and block explorers can see the addresses or transactions you check. Override their URLs in `.env` to use your own nodes. CoinGecko supplies price estimates. Lightning confirmation depends on the receiver's provider. Verify receipt in your wallet before delivering goods.

## Upgrading payment verification

Back up SQLite and the session secret together before the first start. Test the upgrade on a copy with outbound requests disabled. The migration runs on startup. To roll back, restore the matching pre-upgrade backup and app version. A backup may contain old credentials, payment notes and Lightning settlement secrets. Encrypt it, restrict access to the operator and set a deletion date.

- New drafts expire after 24 hours. Unpublishing reserves a published name indefinitely. Releasing it or deleting it through moderation permanently retires the page and its Lightning address.
- The migration reserves live names, legacy drafts containing wallets and names found in payment records. Conflicting owner records take a page offline and block republication. Investigate these with `SELECT slug FROM published_names WHERE owner = '';`. Historical names without surviving records cannot be recovered automatically. Check older backups before reopening registration.
- Old checkout tabs need a reload. Check the wallet first if a payment may already have been sent. Pending legacy Lightning invoices and historical settlements without a matching payment hash go to review. Verified legacy preimages are replaced with payment hashes. Old backups may still contain the original values.
- Use the exact amount, network and token contract shown. Solana requires a wallet that preserves the checkout reference. Static addresses cannot establish the sender's identity. Check ambiguous, partial, excess or late payments directly in the receiving wallet. Dismissing a review removes it from the list without crediting it. Keep monitoring old destinations after switching wallets. Issued invoices and copied addresses can still receive funds.
- The server keeps checking eligible transfers after a payer closes the tab. The admin dashboard shows overdue checks and retries. Check provider connectivity if the wait keeps growing. Detections unresolved for 24 hours go to review. Fiat amounts are estimates from the original quote.
- To accept signed Monero proofs, set `MONERO_PROOF_URL` to a trusted private wallet RPC endpoint including `/json_rpc`. Restrict it to `check_tx_proof` and the app network. Use TLS across hosts. Never expose a wallet RPC service publicly. The proof includes the checkout ID as its message. With this setting empty, the app verifies a transaction-specific key locally. It never needs a seed phrase or spend key.

## Data handling and release checks

Disable request body, cookie and query string logging at the proxy and in tracing tools. Status and proof requests use a checkout token in a POST body. Access expires 24 hours after the checkout deadline. The server stores notes for the recipient and omits them from Lightning invoice requests. Expired checkouts are deleted after one day. Confirmed history, unresolved reviews, transaction identifiers, Lightning payment hashes and name reservations persist across restarts. Keep the database directory private. The app restricts SQLite files to the service user. Apply the same restrictions to exports and backup storage.

The Account page at `/dashboard/account` lists active sessions, optional passkeys and recent activity. Password login works with or without a passkey. Changing a password closes other sessions. Each account keeps up to 50 security events. Login delays apply to repeated failures per username, alongside network limits. These limits are local to the app process.

CI runs on changes and weekly. It checks dependency advisories, rebuilds the patched base and scans the final image for fixable high or critical findings. Protect the release tag pattern in the repository settings and restrict tag creation to release maintainers. A scheduled check does not update a running container. Rebuild with `docker compose build --no-cache pay` and recreate the service to pick up base package fixes, or deploy a newly scanned release.
