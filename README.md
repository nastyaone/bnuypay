![Bnuy Pay](docs/images/banner.webp)

<p align="center">
  <img src="docs/images/wallet.svg" alt="Noncustodial">
  <img src="docs/images/lightning.svg" alt="Lightning">
  <img src="docs/images/passkeys.svg" alt="Passkeys">
  <img src="docs/images/themes.svg" alt="12 themes">
  <a href="docs/self-host.md"><img src="docs/images/docker.svg" alt="Docker"></a>
</p>

One link for all your crypto wallets. Visitors pick an amount in USD or EUR, scan a QR code or open their wallet, and pay you directly.

![Bunny's Bnuy Pay page and confirmed payment](docs/images/showcase.webp)

Accept BTC, Lightning, ETH, SOL, XMR, LTC, USDC, USDT, and USTC across Ethereum, Base, Arbitrum, Optimism, and Polygon.

![Choose a network, scan a QR code, and confirm on-chain for Bunny](docs/images/checkout-flow.webp)

Choose from 12 illustrated themes in light or dark mode, 10 self-hosted fonts, and three layouts. Preview your typeface on your name and bio or the whole payment interface. New pages include the interactive bunny by default. Every published page generates its own Open Graph and X preview card.

![All 12 Bnuy Pay themes in light and dark mode](docs/images/theme-pairs.png)

Manage addresses, track confirmed payments, and read supporter messages from one dashboard. Accounts use usernames, passwords, and optional passkeys, never an email address.

![Bunny's dashboard, confirmed transactions, and share card](docs/images/dashboard.webp)

[Try Bnuy Pay](https://pay.bnuy.cc) · [Self-host with Docker](docs/self-host.md) · [Donate to Nastya](https://pay.bnuy.cc/nastya)

## Develop locally

Use Bun 1.5. Run `bun install --frozen-lockfile`, then `bun run dev` and open [localhost:5173](http://localhost:5173). Keep production `.env` files out of your development checkout.

Run `bun run format`, `bun run check`, `bun test`, and `bun run build` before submitting changes.
