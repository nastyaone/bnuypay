import { providerJson } from "./limits";
import Decimal from "decimal.js";
import { error } from "@sveltejs/kit";
import type { Database } from "bun:sqlite";
import {
  assets,
  coins,
  fiats,
  validAmount,
  validUSD,
  type Coin,
  type Fiat,
  type Quote,
} from "../pay";

const ids: Record<Coin, string> = {
  BTC: "bitcoin",
  LN: "bitcoin",
  ETH: "ethereum",
  SOL: "solana",
  XMR: "monero",
  USDT: "tether",
  USDC: "usd-coin",
  USTC: "terrausd",
  LTC: "litecoin",
};
const uniqueIds = [...new Set(Object.values(ids))];
const endpoint =
  "https://api.coingecko.com/api/v3/simple/price?ids=" +
  uniqueIds.join(",") +
  "&vs_currencies=usd,eur&include_last_updated_at=true";
type Rate = {
  id: string;
  coin: Coin;
  fiat: Fiat;
  price: string;
  updated: number;
  expires: number;
};
const minute = 60000;
const unavailable = (fiat: Fiat) =>
  error(503, `${fiat} rates are unavailable. Please try again shortly.`);
const Money = Decimal.clone({ precision: 48, rounding: Decimal.ROUND_HALF_UP });

export function convert(coin: Coin, fiatValue: string, rate: string) {
  if (!validUSD(fiatValue))
    error(400, "Enter a positive amount with up to two decimals.");
  const amount = new Money(fiatValue)
    .div(rate)
    .toDecimalPlaces(assets[coin][2])
    .toFixed();
  if (!validAmount(coin, amount))
    error(400, "Choose another amount for this currency.");
  return { amount, usd: new Money(fiatValue).toFixed(2) };
}

// Persist market snapshots only. No page, address or visitor data is sent upstream.
export function createRates(
  db: Database,
  fetchRates: (url: string, init: RequestInit) => Promise<Response> = fetch,
  now = Date.now,
) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS rates(id TEXT PRIMARY KEY,coin TEXT NOT NULL,price TEXT NOT NULL,updated INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS rate_time ON rates(updated)",
  );
  if (
    !db
      .query("SELECT 1 FROM pragma_table_info('rates') WHERE name='fiat'")
      .get()
  ) {
    db.exec("ALTER TABLE rates ADD COLUMN fiat TEXT NOT NULL DEFAULT 'USD'");
  }
  if (
    !db
      .query("SELECT 1 FROM pragma_table_info('rates') WHERE name='expires'")
      .get()
  )
    db.exec("ALTER TABLE rates ADD COLUMN expires INTEGER NOT NULL DEFAULT 0");
  let nextFetch = 0,
    pending: Promise<void> | undefined;
  const current = new Map<string, Rate>();

  async function refresh() {
    nextFetch = now() + 10000;
    const key = process.env.COINGECKO_DEMO_KEY;
    const response = await fetchRates(endpoint, {
      signal: AbortSignal.timeout(5000),
      headers: key ? { "x-cg-demo-api-key": key } : {},
    });
    if (!response.ok) throw Error("Rate provider unavailable");
    const prices = await providerJson(response);
    const at = now();
    const rows: Rate[] = [];
    const fiatKeys: Fiat[] = ["USD", "EUR"];
    for (const coin of coins) {
      const value = prices?.[ids[coin]];
      if (!Number.isSafeInteger(value?.last_updated_at)) continue;
      const updated = value.last_updated_at * 1000;
      if (updated > at + 30000 || at - updated >= 4 * minute) continue;
      for (const fiat of fiatKeys) {
        const spot = value?.[fiat.toLowerCase()];
        if (!Number.isFinite(spot) || spot <= 0) continue;
        rows.push({
          coin,
          fiat,
          price: new Money(spot).toFixed(),
          updated,
          expires: Math.min(at + 2 * minute, updated + 5 * minute),
          id: crypto.randomUUID(),
        });
      }
    }
    db.transaction(() => {
      db.query("DELETE FROM rates WHERE updated<?").run(at - 5 * minute);
      for (const r of rows)
        db.query(
          "INSERT INTO rates(id,coin,fiat,price,updated,expires) VALUES(?,?,?,?,?,?)",
        ).run(r.id, r.coin, r.fiat, r.price, r.updated, r.expires);
    })();
    for (const r of rows) current.set(`${r.coin}:${r.fiat}`, r);
    if (rows.length) nextFetch = at + minute;
  }

  return {
    async quote(
      coin: Coin,
      fiatAmount: string,
      fiat: Fiat = "USD",
    ): Promise<Quote> {
      const f: Fiat = Object.hasOwn(fiats, fiat) ? fiat : "USD";
      if (!validUSD(fiatAmount))
        error(400, `Enter a ${f} amount with up to two decimals.`);
      if (!pending && now() >= nextFetch)
        pending = refresh()
          .catch(() => {
            nextFetch = now() + 10000;
          })
          .finally(() => {
            pending = undefined;
          });
      await pending;
      const r = current.get(`${coin}:${f}`);
      if (!r || now() >= r.expires || now() - r.updated >= 4 * minute)
        return unavailable(f);
      return {
        coin,
        fiat: f,
        ...convert(coin, fiatAmount, r.price),
        rate: r.price,
        rateId: r.id,
        ttl: r.expires - now(),
      };
    },
    // Only the frozen intent survives this deadline. Reusing the snapshot cannot extend it.
    reported(coin: Coin, fiatAmount: string, id: string, fiat: Fiat = "USD") {
      const f: Fiat = Object.hasOwn(fiats, fiat) ? fiat : "USD";
      const r =
        typeof id === "string" &&
        db
          .query<Rate, [string, string, string, number]>(
            "SELECT * FROM rates WHERE id=? AND coin=? AND fiat=? AND expires>?",
          )
          .get(id, coin, f, now());
      if (!r) error(409, "This quote is no longer available.");
      return {
        fiat: f,
        quoteExpires: r.expires,
        quotedAt: r.updated,
        ...convert(coin, fiatAmount, r.price),
      };
    },
  };
}
