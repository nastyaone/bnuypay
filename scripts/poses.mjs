// Bake the live shader's resting poses for browsers without WebGL.
import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import sharp from "sharp";

const browser = await chromium.launch({
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  const shader = await readFile("src/lib/bunny.frag", "utf8");
  const source = await readFile("src/lib/bunny-model.ts", "utf8");
  await page.addScriptTag({
    content: stripTypeScriptTypes(
      source
        .replace(/^import .*/, `const fragment = ${JSON.stringify(shader)};`)
        .replace("export function", "function"),
    ),
  });
  for (const pose of ["Sitting", "Sleeping", "Waving"]) {
    const data = await page.evaluate((pose) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 512;
      const model = bunnyModel(canvas);
      if (!model) throw Error("WebGL model unavailable");
      model.draw(0, pose, 0, 0);
      const result = canvas.toDataURL();
      model.destroy();
      return result;
    }, pose);
    await sharp(Buffer.from(data.split(",")[1], "base64"))
      .resize(240)
      .webp({ quality: 95 })
      .toFile(`static/bunny-${pose.toLowerCase()}.webp`);
  }
} finally {
  await browser.close();
}
