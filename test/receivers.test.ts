import { test, expect } from "bun:test";
import {
  fresh,
  publicProfile,
  activeNetworks,
  receiverAddress,
  evmNetworks,
  paymentMethods,
  receiversFor,
  setReceivers,
  uri,
} from "../src/lib/pay";
import { readReceiver } from "../src/lib/receive-link";
import { validate } from "../src/lib/server/validate";
const a = "0x" + "1".repeat(40),
  b = "0x" + "2".repeat(40),
  spare = "0x" + "3".repeat(40);

test("explicit network links identify the receiver without guessing from a bare address", () => {
  expect(readReceiver("USDC", a)).toEqual({ address: a });
  expect(readReceiver("USDC", "base:" + a)).toEqual({
    network: "base",
    address: a,
  });
  expect(readReceiver("USDT", "https://arbiscan.io/address/" + b)).toEqual({
    network: "arbitrum",
    address: b,
  });
  expect(readReceiver("USDC", uri("USDC", a, "10", null, "base"))).toEqual({
    network: "base",
    address: a,
  });
  for (const link of [
    uri("USDT", a, "10", null, "base"),
    "https://basescan.org.invalid/address/" + a,
    "ethereum:" + a + "@999999",
    evmNetworks.ethereum.contracts.USDC,
  ])
    expect(readReceiver("USDC", link).error).toBeTruthy();
  expect(readReceiver("ETH", "polygon:" + a).error).toBeTruthy();
});

test("saved alternatives stay private and routing is unique per coin and chain", () => {
  const p = fresh("example");
  setReceivers(p, "USDC", [
    { address: a, network: "base", active: true },
    { address: b, network: "arbitrum", active: true },
    { address: spare, network: "base", active: false },
  ]);
  const clean = validate(p, p.slug);
  const pub = publicProfile(clean);
  expect(JSON.stringify(pub)).not.toContain(spare);
  expect(receiversFor(clean, "USDC")).toHaveLength(3);
  expect(activeNetworks(pub, "USDC")).toEqual(["base", "arbitrum"]);
  expect(receiverAddress(pub, "USDC", "arbitrum")).toBe(b);
  expect(receiverAddress(pub, "USDC", "ethereum")).toBeUndefined();
  expect(receiverAddress(pub, "USDT", "base")).toBeUndefined();
  const list = receiversFor(p, "USDC");
  list[2].active = true;
  expect(() => validate(p, p.slug)).toThrow();
  list[0].active = false;
  expect(validate(p, p.slug).wallets.USDC).toBe(b);
  list[2].address = a;
  expect(() => validate(p, p.slug)).toThrow();
  list[2].address = spare;
  list[2].network = null;
  expect(() => validate(p, p.slug)).toThrow();
});

test("legacy addresses stay available only on previously supported networks", () => {
  const p = fresh("example");
  p.wallets.ETH = a;
  p.networks = ["base", "polygon", "ethereum"];
  expect(activeNetworks(p, "ETH")).toEqual(["base", "ethereum"]);
  setReceivers(
    p,
    "ETH",
    receiversFor(p, "ETH").map((r) => ({ ...r, active: false })),
  );
  expect(paymentMethods(p)).toEqual([]);
  expect(JSON.stringify(publicProfile(p))).not.toContain(a);
});

test("Lightning recommendation is opt-out per profile", () => {
  const p = fresh("example");
  delete p.showRecommended;
  expect(validate(p, p.slug).showRecommended).toBe(true);
  p.showRecommended = false;
  expect(validate(p, p.slug).showRecommended).toBe(false);
});
