import { chromium } from "playwright";
import assert from "node:assert/strict";
import { createServer } from "node:http";
// Local Esplora fixture for the temporary database in scripts/test.sh.
let mined = false,
  units = 0;
const esplora = createServer((req, res) => {
  if (req.url.endsWith("/blocks/tip/height"))
    return res.end(mined ? "900001" : "900000");
  const tx = {
    txid: "a".repeat(64),
    status: mined
      ? {
          confirmed: true,
          block_height: 900001,
          block_time: Math.floor(Date.now() / 1000),
        }
      : { confirmed: false },
    vout: [
      {
        scriptpubkey_address: "1BoatSLRHtKNngkdXEeobR76b53LETtpyT",
        value: units,
      },
    ],
  };
  res.end(
    JSON.stringify(req.url.includes("/address/") ? (units ? [tx] : []) : tx),
  );
});
esplora.listen(5185, "127.0.0.1");
const b = await chromium.launch({ args: ["--no-sandbox"] });
const p = await b.newPage({ viewport: { width: 1280, height: 880 } });
const host = "http://localhost:5174";
const user = "bunny",
  slug = "bunny";
let pw = crypto.randomUUID();
const navigate = (name) => p.getByRole("link", { name, exact: true }).click();
const click = (name) =>
  p.getByRole("button", { name, exact: true }).first().click();
const fill = (name, v) => p.getByLabel(name, { exact: true }).fill(v);
const wait = (ms) => p.waitForTimeout(ms);
const shot = async (name) => {
  await wait(900);
  await p.screenshot({ path: "shots/" + name + ".png", fullPage: true });
  console.log(name);
};
p.on("pageerror", console.error);
p.on("response", (r) => {
  if (r.status() >= 400) console.log(r.status(), r.url());
});
p.setDefaultTimeout(24000);
await p.addInitScript(() => {
  window.chimes = 0;
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...args) {
    if (this.buffer?.duration === 0.8) window.chimes++;
    return start.apply(this, args);
  };
});
try {
  await p.goto(host, { timeout: 60000 });
  await wait(1800);
  await shot("Home");
  await click("How it works");
  await shot("Guide");
  await click("Close");
  await click("Privacy");
  await shot("Privacy");
  await click("Close");
  await p.setViewportSize({ width: 390, height: 844 });
  await shot("Mobile");
  await p.setViewportSize({ width: 1280, height: 880 });
  await fill("Your payment link", slug);
  await p.getByText("Available", { exact: true }).waitFor();
  await shot("Claim");
  const button = p.getByRole("button", { name: "Claim link" });
  const width = (await button.boundingBox()).width;
  await fill("Your payment link", slug + "x");
  await wait(100);
  assert(await button.isDisabled());
  assert.equal((await button.boundingBox()).width, width);
  await fill("Your payment link", slug);
  await click("Claim link");
  await p.waitForURL("**/signup*");
  await shot("Signup");
  assert.equal(await p.locator("input").count(), 2);
  await fill("Username", user);
  await fill("Password", pw);
  await click("Create account & claim");

  await p.waitForURL("**/dashboard");
  await fill("Display name", "bunny");
  await fill(
    "Bio",
    "I make tiny tools for the web. Thanks for supporting my work!",
  );
  await click("GitHub");
  assert.equal(await p.getByLabel("Link 1 label").inputValue(), "GitHub");
  assert.equal(await p.getByLabel("Link 1 URL").inputValue(), "");
  await click("Remove link");
  await click("Custom link");
  assert.equal(
    await p.getByLabel("Link 1 label").getAttribute("placeholder"),
    "Link name",
  );
  await fill("Link 1 label", "GitHub");
  await fill("Link 1 URL", "https://github.com/");
  await p.getByRole("button", { name: /Payment options/ }).click();
  await click("Wallets");
  for (const [coin, a] of Object.entries({
    BTC: "1BoatSLRHtKNngkdXEeobR76b53LETtpyT",
    ETH: "0x000000000000000000000000000000000000dEaD",
    USDC: "0x000000000000000000000000000000000000dEaD",
  })) {
    await p.locator(`.wallet-toggle[data-coin="${coin}"]`).click();
    if (coin === "BTC") {
      await fill(coin + " address", a);
      await click("Add address");
      await p.locator(".editor .address").first().waitFor();
    } else {
      const picker = p.getByRole("dialog", { name: "Choose a network" });
      await picker.waitFor();
      assert.equal(await picker.locator("input, textarea").count(), 0);
      for (const net of ["base", "optimism"]) {
        const row = picker.locator('[data-network="' + net + '"]');
        await row.click();
        assert.equal(await p.locator("dialog.picker input").count(), 1);
        await fill(coin + " receiving URL or address", a);
        await click("Save address");
        await row.locator(".check").waitFor();
      }
      await click("Done");
    }
  }
  await shot("Wallets");
  await p.locator(".save-state.saved").first().waitFor();
  await click("Profile");
  await shot("Profile");
  assert.equal(await p.getByText("Avatar", { exact: true }).count(), 0);
  await click("Design");
  await shot("Design");
  for (const [theme, layout, font, shape] of [
    ["Dusk", "Compact", "Instrument Serif", "Soft"],
    ["Sakura", "Split", "JetBrains Mono", "Square"],
    ["Mist", "Classic", "Inter", "Round"],
    ["Midnight", "Compact", "Inter", "Soft"],
    ["Cloud", "Classic", "Inter", "Round"],
  ]) {
    await click(theme === "Midnight" ? "Dark" : "Light");
    for (const n of [theme, layout, shape]) await click(n);
    await click("Choose font");
    await click(font);
    await click("Apply font");
    if (theme !== "Cloud") await shot(theme);
  }
  await click("Publish page");
  await p.getByText("Published", { exact: true }).waitFor();
  await click("Profile");
  await fill("Bio", "I make tiny tools for the web. Thanks for your support!");
  await navigate("Account");
  await p.waitForURL(host + "/dashboard/account");
  await p.getByText("Optional", { exact: true }).waitFor();
  await shot("Account");
  for (const width of [1440, 1024, 820, 768, 390, 320]) {
    await p.setViewportSize({ width, height: 844 });
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "Account overflow at " + width,
    );
    if (width === 390) await shot("MobileAccount");
  }
  await p.setViewportSize({ width: 1280, height: 880 });
  await navigate("My page");
  await p.waitForURL(host + "/dashboard");
  assert.equal(await p.getByLabel("Display name").inputValue(), "bunny");
  assert.equal(
    await p.getByLabel("Bio", { exact: true }).inputValue(),
    "I make tiny tools for the web. Thanks for your support!",
  );
  await navigate("Account");
  await click("Change password");
  await fill("Current password", pw);
  pw = crypto.randomUUID();
  await fill("New password", pw);
  await click("Update password");
  await p
    .getByText("Password changed. Other sessions closed.", { exact: true })
    .waitFor();
  const cdp = await p.context().newCDPSession(p);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await click("Add passkey");
  await p.getByText("Passkey connected").waitFor();
  await click("Log out");
  await p.waitForURL(host + "/");
  await p.goto(host + "/login");
  await shot("Login");
  await fill("Username", user);
  await fill("Password", pw);
  await click("Continue");

  await p.waitForURL("**/dashboard");
  await p.goto(host + "/" + slug);
  await shot("Public");
  assert.equal(await p.locator(".identity img, .avatar").count(), 0);
  await p.setViewportSize({ width: 390, height: 844 });
  await shot("MobilePay");
  await p.locator(".method").filter({ hasText: "Ethereum" }).click();
  await p.getByText("Choose a network", { exact: true }).waitFor();
  await shot("Network");
  await p.locator('.network-option[data-network="optimism"]').click();
  await p.locator(".chain").getByText("Optimism").waitFor();
  await click("Go back");
  await p.getByText("Choose a network", { exact: true }).waitFor();
  await click("Go back");
  await p.locator(".method").first().click();
  const amount = p.getByLabel("Amount in USD");
  await amount.fill("12,34");
  assert.equal(await amount.inputValue(), "12.34");
  await amount.clear();
  // Simulate a provider returning after the displayed quote expires.
  await p.route(
    "**/api/quote",
    (route) =>
      route.fulfill({
        json: {
          usd: "10.00",
          amount: "0.0002",
          coin: "BTC",
          fiat: "USD",
          rateId: "short",
          ttl: 2000,
        },
      }),
    { times: 1 },
  );
  await p.route(
    "**/api/intent",
    async (route) => {
      await wait(2100);
      await route.fulfill({
        status: 409,
        json: { message: "Quote expired. Refresh and try again." },
      });
    },
    { times: 1 },
  );
  await click("$10");
  await click("Continue");
  await p.getByRole("button", { name: "Retry rate" }).waitFor();
  assert.equal(await amount.inputValue(), "10");
  const response = p.waitForResponse(
    (r) => r.url().endsWith("/api/quote") && r.request().method() === "POST",
  );
  await click("Retry rate");
  const price = await (await response).json();
  assert.equal(price.usd, "10.00", JSON.stringify(price));
  await p.getByText("≈ " + price.amount + " BTC").waitFor();
  assert.equal(await amount.inputValue(), "10");
  assert.equal(
    (await p.locator(".conversion").innerText()).trim(),
    "≈ " + price.amount + " BTC",
  );
  await click("Add a message");
  await p
    .locator("textarea")
    .fill("Your tools made my week. Thank you, bunny!");
  await shot("Amount");
  await click("Continue");
  await p.locator(".qr").waitFor();
  assert.equal(await p.locator(".request h2").innerText(), "$10.00");
  assert(
    (await p.locator("a.action").getAttribute("href")).endsWith(
      "?amount=" + price.amount,
    ),
  );
  await shot("Wallet");
  await click("Check by transaction ID");
  await shot("Note");
  await click("Go back");
  units = Math.round(Number(price.amount) * 1e8);
  await p.getByText("Confirming payment", { exact: true }).waitFor();
  assert.equal(await p.evaluate(() => window.chimes), 0);
  assert.equal(await p.locator(".claim-page").count(), 0);
  await shot("Detected");
  mined = true;
  await p.getByText("Payment successful", { exact: true }).waitFor();
  await wait(300);
  assert.equal(await p.evaluate(() => window.chimes), 1);
  await shot("Thanks");
  await p.getByRole("link", { name: "Claim yours" }).click();
  await p.waitForURL("**/#claim");
  await p.setViewportSize({ width: 1280, height: 880 });
  await p.goto(host + "/dashboard");
  await click("Transactions");
  await p.getByText("Your tools made my week. Thank you, bunny!").waitFor();
  await p.getByText("$10.00").waitFor();
  assert.equal(await p.evaluate(() => window.chimes), 0);
  await p.getByText(price.amount + " BTC", { exact: false }).waitFor();
  await shot("Transactions");
  await click("Unpublish");
  await p.getByText("Page unpublished").waitFor();
  assert.equal((await p.request.get(host + "/" + slug)).status(), 404);
  await click("Profile");
  await click("Release link");
  await shot("Release");
  await p.locator("dialog").getByText("Release link", { exact: true }).click();
  await p.getByText("Choose your link").waitFor();
  await shot("Released");
  await navigate("Account");
  await click("Log out");
  await p.waitForURL(host + "/");
  await p.goto(host + "/login");
  await click("Log in with a passkey");
  await p.waitForURL("**/dashboard");
  console.log("Passkey login passed");
  await navigate("Account");
  await click("Remove passkey");
  await p.getByRole("status").filter({ hasText: "Passkey removed" }).waitFor();
  await click("Log out");
  await p.waitForURL(host + "/");
  await p.goto(host + "/login");
  await fill("Username", user);
  await fill("Password", pw);
  await click("Continue");
  await p.waitForURL("**/dashboard");
  console.log("Password login without passkeys passed");
  await p.goto(host + "/" + slug);
  await shot("Unavailable");
} catch (e) {
  console.log((await p.locator("body").innerText()).slice(0, 800));
  throw e;
} finally {
  esplora.close();
  await b.close();
}
