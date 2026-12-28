import { expect, test } from "bun:test";
import { embedMeta } from "../src/lib/embed";
import { coins, fresh, themes, type Profile } from "../src/lib/pay";
import { renderShare } from "../src/lib/server/share";

test("share images render every theme with long names and all payment methods", async () => {
  const p = fresh("example");
  p.name = "W".repeat(32);
  p.wallets = Object.fromEntries(coins.map((c) => [c, "example"]));
  for (const theme of Object.keys(themes) as Profile["theme"][]) {
    p.theme = theme;
    p.bunny = !p.bunny;
    const format = p.bunny ? "og" : "x";
    const image = await renderShare(p, format);
    expect(image.readUInt32BE(16)).toBe(1200);
    expect(image.readUInt32BE(20)).toBe(format === "x" ? 600 : 630);
  }
});
test("cards reflect enabled coins, independent of wallet address", async () => {
  const p = fresh("example");
  p.wallets = { BTC: "one" };
  const first = await renderShare(p, "og");
  p.wallets.BTC = "two";
  expect(first.equals(await renderShare(p, "og"))).toBe(true);
  p.wallets = { XMR: "two" };
  expect(first.equals(await renderShare(p, "og"))).toBe(false);
});

test("share cards always feature the bunny even when hidden on the payment page", async () => {
  const p = fresh("example");
  p.wallets = { LN: "one", XMR: "two" };
  p.bunny = false;
  const card = await renderShare(p, "x");
  p.bunny = true;
  expect(card.equals(await renderShare(p, "x"))).toBe(true);
});

test("embed metadata keeps bio separate from payment methods and formats provider cleanly", () => {
  const p = fresh("nastya");
  p.name = "nastya";
  p.bio = "sillyness";
  p.wallets = { LN: "a@b.com", XMR: "xmr" };
  const withBio = embedMeta(p);
  expect(withBio.title).toBe("Pay nastya");
  expect(withBio.pageTitle).toBe("Pay nastya • Bnuy Pay");
  expect(withBio.siteName).toBe("Bnuy Pay · Lightning & Monero");
  expect(withBio.description).toBe("sillyness");

  p.bio = "";
  const withoutBio = embedMeta(p);
  expect(withoutBio.description).toBe("Send crypto directly to nastya.");
  expect(withoutBio.siteName).toBe("Bnuy Pay · Lightning & Monero");

  p.wallets = {
    BTC: "a",
    LN: "b@c.com",
    ETH: "0x000000000000000000000000000000000000dEaD",
    SOL: "d",
    XMR: "e",
  };
  expect(embedMeta(p).siteName).toBe("Bnuy Pay · BTC, LN, ETH & 2 more");
});
