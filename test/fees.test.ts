import { expect, test } from "bun:test";
import { fresh, networksForCoin, paymentMethods } from "../src/lib/pay";
import { typicalFee } from "../src/lib/fees";

test("fee guide follows the networks available to each asset", () => {
  expect(typicalFee("ETH", ["base", "ethereum"])).toBe("Varies");
  expect(typicalFee("USDC", ["base", "arbitrum"])).toBe("Low");
  expect(typicalFee("USDT", ["ethereum"])).toBe("High");
  expect(typicalFee("ETH", ["ethereum", "polygon"])).toBe("High");
  expect(typicalFee("ETH", ["polygon"])).toBe("Unavailable");
  expect(typicalFee("LN")).toBe("Low");
  expect(typicalFee("BTC")).toBe("Medium");
});

test("mainnet requires opt-in and disabled networks are never substituted", () => {
  const p = fresh("example");
  for (const c of ["ETH", "USDC", "USDT"] as const) {
    expect(networksForCoin(c, p.networks)[0]).toBe("base");
    expect(networksForCoin(c)).not.toContain("ethereum");
    expect(networksForCoin(c, [])).toEqual([]);
    expect(networksForCoin(c, ["ethereum"])).toEqual(["ethereum"]);
  }
  p.wallets = { ETH: "example", USDC: "example" };
  p.networks = ["polygon"];
  expect(paymentMethods(p)).toEqual(["USDC"]);
  p.networks.push("ethereum");
  expect(paymentMethods(p)).toEqual(["ETH", "USDC"]);
});
