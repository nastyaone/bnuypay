# Self-host Bnuy Pay

Use a Linux server with Docker Compose v2.30 or later, Bash, OpenSSL, and `flock`. Point your domain at the server and use your existing reverse proxy to terminate HTTPS.

## Install from a release

Download `bnuypay-self-host.tar.gz` from the [release you want to run](https://github.com/nastyaone/bnuypay/releases). Extract it into the directory where you want to manage the instance. The bundle pins the image to that release.

```sh
tar -xzf bnuypay-self-host.tar.gz
cd bnuypay-self-host
./bnuy init https://pay.example.com
docker compose up -d --wait
./bnuy owner myusername
```

`init` makes a private `.env` with a generated session secret. Use your own HTTPS origin without a trailing slash. Keep the same origin and secret across upgrades so passkeys and active sessions continue to work.

Forward your domain to `127.0.0.1:3000`. Set `PORT` in `.env` to change the host port. Keep one app container per database. If you trust a client-IP header, set `ADDRESS_HEADER` to the header your proxy overwrites and keep the app port reachable only by the proxy. Use `TRUST_CLOUDFLARE=true` only when every request comes through a trusted Cloudflare proxy.

Signups start closed. The `owner` command prompts for a password and creates the first admin. On an existing instance with no admin, use `./bnuy owner --promote myusername` to grant an existing active user access. Sign in at `/login` and open **Admin → Self-hosting**.

## Choose a homepage

Publish a payment page, then choose it under **Admin → Self-hosting → Homepage** and select **Save homepage**. Visitors can pay directly at your domain's root. The page keeps its original share link. Choose **Bnuy Pay landing page** to restore the default. If the selected page is unpublished or its owner is suspended, the root shows the default until the page becomes public again. Deleting the selected page resets the setting.

## Configure and check the instance

- Set `SIGNUPS_ENABLED=true` if you want to accept registrations through `/signup`.
- To protect signup and password login, register your hostname in Cloudflare Turnstile. Set `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` and `TURNSTILE_ENABLED=true`. The app requires both keys when enabled.
- Set `GITHUB_LINK_ENABLED=false` to hide the GitHub icon in the landing page footer.
- Set `PAYMENT_FOOTER_ENABLED=false` to hide the Bnuy Pay link and icon at the bottom of every payment page, including a payment page used as your homepage.
- Apply configuration changes with `docker compose up -d --wait`. Test sign-in on your public domain. You can add a passkey on the Account page.

`GET /api/health` reports readiness after startup migrations and a SQLite check. It can be used as an uptime probe. Run `./bnuy doctor` to check local readiness, public HTTPS, proxy access to login, and the on-chain providers from the app container. Use `./bnuy doctor --local` before your domain or proxy is ready. Lightning and private wallet proof services depend on the receiver's setup.

## Back up and upgrade

Compose keeps SQLite in the `data` volume. Run these commands from the instance directory.

```sh
./bnuy backup backups/2026-12-29
./bnuy upgrade ghcr.io/nastyaone/bnuypay:VERSION
```

Replace `VERSION` with the exact release version. Download and review that release's notes for any required Compose or tooling changes. The backup command takes a consistent SQLite snapshot while the app runs, checks it, and saves the instance's `.env`, exact image, and file checksums. Registry images are recorded by digest. A locally built image is saved in the backup itself.

Upgrade downloads the target image first, briefly stops the app to take a final verified snapshot, then starts the new image and waits for readiness. You can supply a backup directory as the second argument. If the service fails to start after the upgrade, the command stops it and prints the path to the recovery snapshot. Inspect `docker compose logs --tail 50 pay` for the startup error.

Backups contain session secrets, credentials and payment history. Keep encrypted copies off the server. Keep the old image accessible in the registry or retain the image archive in the backup.

## Restore on a new volume

Use a fresh extraction of the self-host bundle on the same platform as the backup. Leave it without an `.env` file. On the same host, stop the original project first if it uses the same port. Use a distinct Compose project name.

```sh
COMPOSE_PROJECT_NAME=bnuy-recovery ./bnuy restore /path/to/backup
```

Restore verifies the snapshot and image, writes the database to a fresh volume, and starts the matching version with its settings and secret. Test the public login and homepage after recovery. Rolling back to a snapshot also rolls back the payment history written since that snapshot. Check affected payments in your receiving wallets before reopening the instance.

## Build from source

In a checkout, run the source equivalents of the release commands.

```sh
./ops/bnuy init https://pay.example.com
docker compose up -d --build --wait
./ops/bnuy owner myusername
```

Set a local `BNUY_IMAGE` tag in `.env` when you build from source. Keep using the same Compose project to retain its data volume. For an existing installation moving to a bundle, keep the same project name and `.env`, or use the backup and restore workflow to move it to a new project.

CI checks pull requests and `main` without pushing images. A version tag builds and scans the image, runs the self-host lifecycle test, then publishes the image and bundle. Pre-releases use their own version tags.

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
