import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch();
try {
  const p = await b.newPage();
  p.on("pageerror", console.error);
  await p.goto("http://localhost:5173/");
  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
    [820, 1180],
    [768, 1024],
    [390, 844],
    [320, 640],
  ]) {
    await p.setViewportSize({ width, height });
    await p.waitForTimeout(300);
    const result = await p.evaluate(() => [
      document.documentElement.scrollWidth,
      document.querySelector("input").getBoundingClientRect().bottom,
    ]);
    console.log(width, result);
    assert(result[0] <= width && result[1] <= height);
  }
  for (const name of ["Start", "Dashboard", "Design", "Payment"]) {
    await p.setViewportSize({ width: 728, height: 700 });
    await p.goto("file://" + process.cwd() + "/shots/" + name + ".html");
    for (const button of await p.locator("button").all()) {
      await button.click();
      assert(
        await p.locator("img:visible").evaluate((img) => img.naturalWidth > 0),
      );
    }
    console.log(name, "gallery ok");
  }
} finally {
  await b.close();
}
