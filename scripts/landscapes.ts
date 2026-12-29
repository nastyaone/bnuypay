// Run with bun scripts/landscapes.ts to rebuild the paired, grain-textured illustrations.
import { createCanvas } from "@napi-rs/canvas";
import { mkdirSync } from "node:fs";
mkdirSync("static/scenes", { recursive: true });
const palettes = {
  Cloud: [
    "86c4ff eafaff ffffff e0edff 9ebff4",
    "101a48 5377c0 bbd5ff 5979b9 283e83",
  ],
  Dusk: [
    "ffa499 ffe4a9 ffaa80 ed7067 ad425b",
    "351940 ce516f ff995f 933460 421c4d",
  ],
  Sakura: [
    "ffdae9 fff4de ffb9cd f888ad cd4276",
    "361b43 914575 ffadcd cb4a87 682457",
  ],
  Iris: [
    "bfafff ffe3fa e8c0ff a68aef 714ac5",
    "1c1648 7955c9 f7b4ff 8d59db 45219b",
  ],
  Mist: [
    "bee3da f2f9da a7ceaf 579d88 236761",
    "0a2835 35737a 86d4bc 29766e 073e48",
  ],
  Dune: [
    "ffdaa1 fff0cd fcc576 e59652 b85a36",
    "362039 a5504a ffa75b b95338 682541",
  ],
  Lagoon: [
    "72e0eb fff8d8 70e6da 03b7c8 007cb3",
    "02203e 036c8e 43ffe5 0097aa 003862",
  ],
  Midnight: [
    "a1bafb f9dcff a69ced 686bce 44428d",
    "080e28 36448d 99aaff 383478 161539",
  ],
  Aurora: [
    "76ddd1 f9fbd6 72dacf 539eca 5059a7",
    "061631 0d4765 51ffd0 1d8897 123058",
  ],
  Alpine: [
    "9ccfff ffecdf b4c9f1 6788c2 2f507e",
    "101733 7f6097 dcbef2 53528b 192750",
  ],
  Meadow: [
    "acdeff fff8c7 c4e984 89c453 42844e",
    "132943 457578 b7d86f 387963 123f44",
  ],
  Ember: [
    "ffbf78 ffefaf f6a143 d95322 982832",
    "271532 a43338 ff9733 cf362a 601935",
  ],
};
for (const [i, [name, pair]] of Object.entries(palettes).entries())
  for (const dark of [false, true]) {
    const [sky, haze, far, mid, near] = pair[+dark]
      .split(" ")
      .map((v) => "#" + v);
    const canvas = createCanvas(1600, 1200),
      c = canvas.getContext("2d");
    let seed = i + 124;
    function rand() {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    }
    function gradient(y: number, end: number, ...colors: string[]) {
      const g = c.createLinearGradient(0, y, 0, end);
      colors.forEach((v, j) => g.addColorStop(j / (colors.length - 1), v));
      return g;
    }
    c.fillStyle = gradient(0, 930, sky, haze);
    c.fillRect(0, 0, 1600, 1200);
    if (name === "Aurora" || name === "Iris")
      for (let j = 0; j < 3; j++)
        for (let k = 0; k < 1600; k += 2) {
          const b =
            720 +
            155 * Math.sin(k / 270 + j * 1.9) +
            55 * Math.sin(k / 130 + j);
          c.fillStyle = gradient(
            b - 430,
            b + 150,
            far + "00",
            (j === 1 ? "#ff8aff" : far) + "55",
            haze + "00",
          );
          c.fillRect(k, b - 430, 2, 580);
        }
    c.save();
    c.translate(0, 510);
    c.scale(1, 0.575);
    for (let j = 0; j < 4; j++) {
      const color = [far, mid, mid, near][j];
      function ridge(u: number) {
        const wave =
          Math.sin(u / 310 + i + j * 2.6) * 85 + Math.cos(u / 151 + j) * 31;
        if (name === "Lagoon") return 747 + j * 96 + wave * j * 0.15;
        if (name === "Alpine")
          return (
            720 + j * 105 - Math.abs(((u + 130 * j) % 520) - 260) * 1.12 + wave
          );
        if (name === "Cloud")
          return 705 + j * 116 + 90 * Math.cos(u / 142 + j * 2) + wave * 0.5;
        return 753 + j * 98 + wave;
      }
      c.beginPath();
      c.moveTo(0, 1200);
      for (let u = 0; u <= 1600; u += 2) c.lineTo(u, ridge(u));
      c.lineTo(1600, 1200);
      c.fillStyle = gradient(
        650 + j * 95,
        1000 + j * 90,
        color,
        j % 2 ? haze : near,
      );
      c.fill();
    }
    c.restore();
    // Keep the content area quiet and leave color at the horizon.
    c.fillStyle = gradient(0, 1200, sky + "f5", sky + "95", haze + "50");
    c.fillRect(0, 0, 1600, 1200);
    const pixels = c.getImageData(0, 0, 1600, 1200);
    for (let k = 0; k < pixels.data.length; k += 4) {
      const grain = (rand() - 0.5) * 8;
      for (let j = 0; j < 3; j++) pixels.data[k + j] += grain;
    }
    c.putImageData(pixels, 0, 0);
    const path = "static/scenes/" + name + (dark ? "-dark" : "");
    await Bun.write(path + ".webp", canvas.toBuffer("image/webp", 83));
    const small = createCanvas(240, 180);
    small.getContext("2d").drawImage(canvas, 0, 0, 240, 180);
    await Bun.write(path + "-thumb.webp", small.toBuffer("image/webp", 90));
  }
