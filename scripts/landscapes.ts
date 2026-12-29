// bun scripts/landscapes.ts rebuilds the scenes and picker previews.
// Both Cloud skies are rendered separately by scripts/render.sh.
import { renderArtwork } from "./artwork";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { mkdirSync } from "node:fs";
import { originalArt, palette } from "../src/lib/pay";

mkdirSync("static/scenes", { recursive: true });

await renderArtwork();
const textures = {
  Mist: "Mist",
  Dune: "Dune",
  Lagoon: "Lagoon",
  Midnight: "Midnight",
  Alpine: "Mist",
} as const;
type Theme = keyof typeof textures;

// Zenith, horizon and the color of the brightest cloud or deepest shadow.
const grades = {
  Mist: ["0c272b 34605d 0b2d32"],
  Dune: ["321b23 995746 502631"],
  Lagoon: ["042333 26829a 032943"],
  Midnight: ["e4e6ff a6b5e3 f9f5ff"],
  Alpine: ["edf6ff e0eaff 6d91bc", "131a34 5a6386 132141"],
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (t: number) => Math.max(0, Math.min(1, t));

for (const theme of Object.keys(textures) as Theme[]) {
  const source = textures[theme];
  const image = await loadImage("static" + originalArt[source]);
  const { width, height } = image;
  for (const dark of [false, true]) {
    const { art, thumbnail } = palette({ theme, dark });
    const canvas = createCanvas(width, height),
      ctx = canvas.getContext("2d");
    if (theme !== source) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(image, 0, 0);
    if (art !== originalArt[source]) {
      const colors = grades[theme];
      const [top, horizon, detail] = (colors[+dark] ?? colors[0])
        .split(" ")
        .map((hex) => [0, 2, 4].map((k) => parseInt(hex.slice(k, k + 2), 16)));
      const pixels = ctx.getImageData(0, 0, width, height);
      const data = pixels.data;
      for (let x = 0; x < width; x++) {
        const u = x / width;
        const ridge =
          0.085 *
          Math.abs(
            Math.sin(u * 11) +
              0.34 * Math.sin(u * 31) +
              0.17 * Math.sin(u * 84) +
              0.05 * Math.cos(u * 220),
          );
        for (let y = 0; y < height; y++) {
          const v = y / height,
            k = (y * width + x) * 4;
          const row =
            theme === "Alpine"
              ? Math.floor((v + ridge * v * (1 - v) * 4) * height)
              : y;
          const idx = 4 * (Math.min(height - 1, row) * width + x);
          const green = data[idx + 1];
          let amount = 0;
          if (source === "Mist") amount = (229 - green) / 77;
          else if (source === "Dune") amount = (238 - green) / 78;
          else if (source === "Lagoon") amount = (218 - data[idx]) / 115;
          else amount = (green - 9 - 24 * v * v) / 75;
          for (let j = 0; j < 3; j++) {
            const base = mix(top[j], horizon[j], v ** 1.5);
            const color = mix(base, detail[j], clamp(amount));
            data[k + j] = color;
          }
        }
      }
      ctx.putImageData(pixels, 0, 0);
      await Bun.write("static" + art, canvas.toBuffer("image/webp", 90));
    }
    const small = createCanvas(240, 180);
    small.getContext("2d").drawImage(canvas, 0, 0, 240, 180);
    await Bun.write("static" + thumbnail, small.toBuffer("image/webp", 90));
  }
}
