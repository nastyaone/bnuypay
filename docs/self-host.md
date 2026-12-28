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
- Apply changes with `docker compose up -d --pull never`. Test sign-in on your public domain and register a backup passkey.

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
