import { expect, test } from "bun:test";
import {
  uri,
  validAmount,
  coins,
  fresh,
  fonts,
  themes,
  palette,
  backgroundFor,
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

test("appearance settings survive saves and preserve legacy defaults", () => {
  const p = fresh("cloud");
  expect(p.bunny).toBeTrue();
  expect(p.uiFont).toBeFalse();
  for (const font of fonts) {
    const result = validate(
      {
        ...p,
        font,
        uiFont: true,
        dark: true,
        bunny: false,
        recommended: "BTC",
      },
      p.slug,
    );
    expect(result).toMatchObject({
      font,
      uiFont: true,
      dark: true,
      bunny: false,
      recommended: "BTC",
    });
  }
  delete p.dark;
  delete p.uiFont;
  p.theme = "Midnight";
  expect(validate(p, p.slug)).toMatchObject({ dark: true, uiFont: false });
  expect(palette({ ...p, dark: false }).dark).toBeFalse();
});

test("each theme has distinct light and dark backgrounds and thumbnails", async () => {
  const paths = new Set<string>();
  for (const theme of Object.keys(themes) as (keyof typeof themes)[]) {
    for (const dark of [false, true]) {
      const { art, thumbnail } = palette({ theme, dark });
      for (const path of [art, thumbnail]) {
        expect(await Bun.file("static" + path).exists()).toBeTrue();
        paths.add(path);
      }
    }
  }
  expect(paths.size).toBe(48);
});

test("intensity preserves the selected scene, including the landing sky", () => {
  expect(palette({ theme: "Cloud", dark: false }).art).toBe("/sky.webp");
  for (const theme of Object.keys(themes) as (keyof typeof themes)[]) {
    for (const dark of [false, true]) {
      for (const intensity of ["Subtle", "Normal", "Vivid"] as const) {
        expect(backgroundFor({ theme, dark, intensity }).art).toBe(
          palette({ theme, dark }).art,
        );
      }
    }
  }
});

test("Subtle replaces the entire illustration with a gradient in both modes", () => {
  for (const theme of Object.keys(themes) as (keyof typeof themes)[]) {
    for (const dark of [false, true]) {
      const subtle = backgroundFor({ theme, dark, intensity: "Subtle" });
      expect(subtle.backgroundImage).toMatch(
        /^linear-gradient\(#[\da-f]{6},#[\da-f]{6}\)$/,
      );
      expect(subtle.filter).toBe("none");
      for (const intensity of ["Normal", "Vivid"] as const) {
        const scene = backgroundFor({ theme, dark, intensity });
        expect(scene.gradient).toBeNull();
        expect(scene.backgroundImage).toBe(`url("${scene.art}?v=2")`);
        expect(scene.thumbnailUrl).toBe(scene.thumbnail + "?v=2");
      }
    }
  }
});
