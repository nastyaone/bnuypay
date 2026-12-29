import { test, expect } from "bun:test";
import { Database } from "bun:sqlite";
import { convert, createRates } from "../src/lib/server/rates";
import { validUSD, uri } from "../src/lib/pay";

test("USD uses cents and rounds each coin to native units only once", () => {
  for (const bad of [
    "0",
    "00",
    "-5",
    "1e4",
    "1.005",
    "Infinity",
    "5&value=2",
    5,
    null,
  ])
    expect(validUSD(bad)).toBeFalse();
  expect(convert("BTC", "10", "60000")).toEqual({
    amount: "0.00016667",
    usd: "10.00",
  });
  expect(convert("ETH", "1.25", "3000").amount).toBe("0.000416666666666667");
  expect(convert("USDC", "5", "0.99").amount).toBe("5.050505");
  expect(convert("USTC", "5", "0.003").amount).toBe("1666.666667");
  expect(uri("ETH", "wallet", convert("ETH", "0.01", "3000").amount)).toBe(
    "ethereum:wallet@1?value=3333333333333",
  );
});

test("coalesces requests, expires stale data and enforces the displayed deadline", async () => {
  const db = new Database(":memory:");
  let time = 1000000000,
    calls = 0,
    price = 50000;
  const rates = createRates(
    db,
    async () => {
      calls++;
      if (price === 0) throw Error("offline");
      return Response.json({
        bitcoin: { usd: price, last_updated_at: Math.floor(time / 1000) },
        monero: { usd: 1, last_updated_at: Math.floor(time / 1000) - 500 },
        ethereum: { usd: -1, last_updated_at: Math.floor(time / 1000) },
      });
    },
    () => time,
  );
  const [q, q2] = await Promise.all([
    rates.quote("BTC", "10"),
    rates.quote("BTC", "20"),
  ]);
  expect(calls).toBe(1);
  expect(q.rateId).toBe(q2.rateId);
  expect(q.ttl).toBe(120000);
  expect(q.amount).toBe("0.0002");
  await expect(rates.quote("XMR", "5")).rejects.toMatchObject({ status: 503 });
  await expect(rates.quote("ETH", "5")).rejects.toMatchObject({ status: 503 });
  time += 60001;
  price = 40000;
  expect((await rates.quote("BTC", "10")).amount).toBe("0.00025");
  expect(calls).toBe(2);
  expect(rates.reported("BTC", "10", q.rateId).amount).toBe(q.amount);
  time += 59999;
  expect(() => rates.reported("BTC", "10", q.rateId)).toThrow();
  price = 0;
  time += 250000;
  await expect(rates.quote("BTC", "10")).rejects.toMatchObject({ status: 503 });
  expect(() => rates.reported("ETH", "10", q.rateId)).toThrow();
  time += 86400000;
  expect(() => rates.reported("BTC", "10", q.rateId)).toThrow();
  db.close();
});
