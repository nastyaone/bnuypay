// bun scripts/landscapes.ts rebuilds alternate color grades and picker previews.
// Keep the original WebPs intact, including the landing page sky.
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { mkdirSync } from "node:fs";
import { originalArt, palette, themes } from "../src/lib/pay";

mkdirSync("static/scenes", { recursive: true });

type Theme = keyof typeof themes;
type Source = keyof typeof originalArt;
const textures: Record<Theme, Source> = {
  ...(Object.fromEntries(
    Object.keys(originalArt).map((name) => [name, name]),
  ) as Record<Source, Source>),
  Alpine: "Mist",
  Meadow: "Dune",
  Aurora: "Midnight",
  Ember: "Dusk",
};

// Zenith, horizon and the color of the brightest cloud or deepest shadow.
const grades = {
  Cloud: ["101a38 315898 93b8e4"],
  Dusk: ["30142b 9e425d f2ab89"],
  Sakura: ["321629 813758 e391b3"],
  Iris: ["1f173c 51489c b5acf8"],
  Mist: ["0c272b 34605d 0b2d32"],
  Dune: ["321b23 995746 502631"],
  Lagoon: ["042333 26829a 032943"],
  Midnight: ["e4e6ff a6b5e3 f9f5ff"],
  Aurora: ["ddf6f7 8ac4d2 e1fff9", "071d32 184269 579da1"],
  Alpine: ["edf6ff e0eaff 6d91bc", "131a34 5a6386 132141"],
  Meadow: ["f3fbe8 e8f2bf 7bab68", "102c29 496f54 133832"],
  Ember: ["ffefe0 ffa36f fff1bd", "2b141b 9c3932 ff9954"],
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (t: number) => Math.max(0, Math.min(1, t));

for (const theme of Object.keys(themes) as Theme[]) {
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
      // Separate texture from the smooth sky ramps in sky.cpp and themes.cpp.
      const cloudRamp = {
        Cloud: [125, 236, 255],
        Dusk: [189, 242, 243],
        Sakura: [206, 243, 246],
        Iris: [190, 239, 246],
      };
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
        const ribbon = 0.58 + 0.13 * Math.cos(u * 7) + 0.035 * Math.sin(u * 16);
        // Sample from the top down so the raised alpine ridges read untouched rows.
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
          else if (source === "Midnight")
            amount = (green - 9 - 24 * v * v) / 75;
          else {
            const [low, high, lit] = cloudRamp[source];
            const sky = mix(
              low,
              high,
              source === "Cloud"
                ? 1 - v
                : clamp(((1 - v) * 1024) / 967.5) ** 0.85,
            );
            const value = source === "Cloud" ? data[idx] : green;
            amount =
              (clamp((v - 0.4) * 6) * (value - sky - 2)) /
              Math.max(23, lit - sky);
          }
          const veil =
            theme === "Aurora"
              ? Math.exp(-(((v - ribbon) / 0.12) ** 2)) *
                (0.5 + 0.5 * Math.cos(u * 9))
              : 0;
          for (let j = 0; j < 3; j++) {
            const base = mix(top[j], horizon[j], v ** 1.5);
            const color = mix(base, detail[j], clamp(amount));
            data[k + j] = mix(
              color,
              (dark ? [36, 188, 153] : [187, 255, 215])[j],
              veil * 0.58,
            );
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
