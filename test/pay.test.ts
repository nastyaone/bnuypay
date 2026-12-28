import { expect, test } from "bun:test";
import {
  uri,
  validAmount,
  coins,
  fresh,
  detectSocialIcon,
} from "../src/lib/pay";
import { validAddress, validate } from "../src/lib/server/validate";
import { bech32 } from "@scure/base";
test("fixed-point conversion preserves wei and token units", () => {
  expect(uri("ETH", "address", "0.000000000000000001")).toBe(
    "ethereum:address@1?value=1",
  );
  expect(uri("USDT", "destination", "12.50")).toEndWith(
    "@1/transfer?address=destination&uint256=12500000",
  );
  expect(uri("USDC", "destination", "0.1")).toEndWith("&uint256=100000");
  expect(uri("XMR", "x", "0.1")).toBe("monero:x?tx_amount=0.1");
  expect(uri("USTC", "terra1", "1")).toBe("terra1");
});
test("amounts reject zero, exponent notation, excess precision and injection", () => {
  for (const c of coins)
    for (const s of [
      "0",
      "00",
      "-1",
      "1e8",
      "1&x=1",
      "0.0",
      "0.0000000000000000001",
    ])
      expect(validAmount(c, s)).toBeFalse();
  expect(validAmount("BTC", "0.00000001")).toBeTrue();
  expect(validAmount("USDC", "0.0000001")).toBeFalse();
});
test("wallet validation and theme allowlist", () => {
  for (const c of coins) expect(validAddress(c, "invalid")).toBeFalse();
  const a = "1BoatSLRHtKNngkdXEeobR76b53LETtpyT";
  expect(validAddress("BTC", a)).toBeTrue();
  expect(validAddress("BTC", a.slice(0, -1) + "X")).toBeFalse();
  expect(validAddress("ETH", a)).toBeFalse();
  expect(
    validAddress(
      "USTC",
      bech32.encode(
        "terra",
        bech32.toWords(crypto.getRandomValues(new Uint8Array(20))),
      ),
    ),
  ).toBeTrue();
  expect(() =>
    validate({ ...fresh("example"), shape: "arbitrary" }, "example"),
  ).toThrow();
});
test("social icon detection supports X, Bluesky, GitHub and custom links", () => {
  expect(detectSocialIcon({ label: "", url: "" })).toBeNull();
  expect(
    detectSocialIcon({ label: "GitHub", url: "https://example.com" }),
  ).toBeNull();
  expect(detectSocialIcon({ label: "X", url: "https://x.com/nastya" })).toBe(
    "x",
  );
  expect(
    detectSocialIcon({ label: "@nastya", url: "https://twitter.com/nastya" }),
  ).toBe("x");
  expect(
    detectSocialIcon({
      label: "Bluesky",
      url: "https://bsky.app/profile/nastya.bsky.social",
    }),
  ).toBe("bluesky");
  expect(
    detectSocialIcon({
      label: "@nastya",
      url: "https://nastya.bsky.social",
    }),
  ).toBe("bluesky");
  expect(
    detectSocialIcon({ label: "Code", url: "https://github.com/nastya" }),
  ).toBe("github");
  expect(
    detectSocialIcon({ label: "Site", url: "https://example.com" }),
  ).toBeNull();
});

test("bunny defaults to the right and remembers its side while hidden", () => {
  const page = fresh("example");
  delete page.bunnySide;
  expect(validate(page, page.slug).bunnySide).toBe("Right");
  page.bunnySide = "Left";
  expect(validate(page, page.slug).bunnySide).toBe("Left");
});

test("appearance settings persist and invalid choices use the original defaults", () => {
  const page = fresh("example");
  const saved = validate(
    { ...page, bunnySize: "Large", bunnyPose: "Sleeping", intensity: "Subtle" },
    page.slug,
  );
  expect(saved).toMatchObject({
    bunnySize: "Large",
    bunnyPose: "Sleeping",
    intensity: "Subtle",
  });
  const invalid = JSON.parse(
    '{"bunnyPose":"unknown","bunnySize":-1,"intensity":100}',
  );
  expect(validate({ ...page, ...invalid }, page.slug)).toMatchObject({
    bunnyPose: "Sitting",
    bunnySize: "Medium",
    intensity: "Normal",
  });
});
