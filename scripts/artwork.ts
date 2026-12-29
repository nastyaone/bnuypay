// Draw in a 1200 x 600 space. Keep the middle quiet behind the payment buttons.
import { createCanvas } from "@napi-rs/canvas";
import sharp from "sharp";
import { palette } from "../src/lib/pay";

export async function renderArtwork() {
  for (const theme of [
    "Dusk",
    "Sakura",
    "Iris",
    "Aurora",
    "Meadow",
    "Ember",
  ] as const) {
    for (const dark of [false, true]) {
      const canvas = createCanvas(2400, 1200),
        c = canvas.getContext("2d");
      c.scale(2, 2);
      let seed = 137;
      function random() {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      }
      const tone = (day: string, night: string) => (dark ? night : day);
      function gradient(y: number, end: number, colors: string[]) {
        const g = c.createLinearGradient(0, y, 0, end);
        colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
        return g;
      }
      function sky(...colors: string[]) {
        c.fillStyle = gradient(0, 600, colors);
        c.fillRect(0, 0, 1200, 600);
      }
      function dot(x: number, y: number, r: number, color: string) {
        c.fillStyle = color;
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
        c.fill();
      }
      function glow(x: number, y: number, r: number, color: string) {
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, color);
        g.addColorStop(1, color.slice(0, 7) + "00");
        c.fillStyle = g;
        c.fillRect(x - r, y - r, 2 * r, 2 * r);
      }
      function stars() {
        for (let i = 0; i < 510; i++)
          dot(
            random() * 1200,
            random() * 550,
            random() ** 3 * 1.1,
            tone("#ffffffac", "#d6f5ff99"),
          );
      }
      if (theme === "Dusk") {
        sky(
          ...(dark
            ? ["#210f2a", "#4a2247", "#ac4962", "#f18a69", "#471b40"]
            : ["#fff3ea", "#ffdfd3", "#ffaf98", "#ffcc99", "#d57b80"]),
        );
        const sun = 878;
        glow(sun, 420, 290, "#ffb04e89");
        glow(sun, 420, 125, "#ffda82b0");
        dot(sun, 423, 47, tone("#fff9e0", "#ffcd8b"));
        c.fillStyle = gradient(
          448,
          600,
          dark
            ? ["#bc5664", "#662e50", "#311731"]
            : ["#ffbd99", "#e89089", "#b5687e"],
        );
        c.fillRect(0, 448, 1200, 152);
        for (let i = 0; i < 4200; i++) {
          const t = random(),
            x = random() * 1200,
            y = 448 + 152 * t * t;
          c.globalAlpha = random() * 0.48;
          c.fillStyle =
            Math.abs(x - sun) < (15 + random() * 54) * (1 + t)
              ? "#fff2b3"
              : random() < 0.5
                ? "#fff0cf72"
                : "#60214f70";
          c.fillRect(x, y, random() * (6 + 32 * t), 0.4 + t * 1.3);
        }
        c.globalAlpha = 1;
        for (let i = 0; i < 3; i++) {
          c.fillStyle = gradient(405, 480, [
            tone("#be697989", "#512344bb"),
            tone("#e48781", "#8b3955"),
          ]);
          c.beginPath();
          c.moveTo(0, 451 + 6 * i);
          for (let x = 0; x <= 520 - i * 140; x++)
            c.lineTo(
              x,
              451 +
                6 * i -
                (1 - x / (520 - i * 140)) *
                  (49 +
                    13 * Math.cos(x / 44 + i * 3) +
                    4 * Math.sin(x / 12) +
                    random() * 1.3),
            );
          c.fill();
        }
      }
      if (theme === "Iris") {
        sky(
          ...(dark
            ? ["#16102f", "#2a205b", "#634eb0"]
            : ["#faf8ff", "#e1dcff", "#a996e8"]),
        );
        for (let layer = 0; layer < 2; layer++) {
          const edge = (x: number) =>
            420 +
            layer * 78 +
            Math.sin(x * 0.0047 + layer * 1.61) * 92 +
            Math.cos(x * 0.008 + layer) * 36;
          const stops = dark
            ? ["#eadaff", "#9772ee", "#503495", "#221753"]
            : ["#ffffff", "#d6c3ff", "#a296ed", "#7865bb"];
          for (let x = 0; x < 1200; x += 0.5) {
            const y = edge(x),
              depth = 195 + 85 * Math.sin(x * 0.005 + layer);
            c.globalAlpha = 0.78;
            c.fillStyle = gradient(y, y + depth, stops);
            c.fillRect(x, y, 0.5, 601 - y);
          }
          c.globalAlpha = 1;
          for (let i = 0; i < 42; i++) {
            c.beginPath();
            for (let x = 0; x <= 1200; x += 3)
              c.lineTo(
                x,
                edge(x) +
                  i * i * 0.052 * (1 + 0.7 * Math.sin(x * 0.005 + layer)),
              );
            c.strokeStyle = i ? "#fffaff26" : "#fffaffbb";
            c.lineWidth = i ? 0.48 : 1.2;
            c.stroke();
          }
        }
      }
      if (theme === "Sakura" || theme === "Meadow") {
        const pink = theme === "Sakura";
        if (pink)
          sky(
            ...(dark
              ? ["#251127", "#502142", "#943f61"]
              : ["#fff8fb", "#ffe7f1", "#f7b7cc"]),
          );
        else
          sky(
            ...(dark
              ? ["#09212a", "#184341", "#50815b"]
              : ["#faffed", "#e8f4cd", "#a7d588"]),
          );
        function flower(
          x: number,
          y: number,
          r: number,
          angle: number,
          loose = false,
        ) {
          c.save();
          c.translate(x, y);
          c.rotate(angle);
          c.scale(r, r);
          const count = pink ? 5 : 12;
          for (let i = 0; i < (loose ? 1 : count); i++) {
            c.rotate((2 * Math.PI) / count);
            c.fillStyle = gradient(
              0,
              -1,
              pink
                ? [
                    tone("#e76791", "#a02f64"),
                    tone("#ffbcd3", "#e4739d"),
                    tone("#fff9f9", "#ffc3d5"),
                  ]
                : [tone("#eedda1", "#9fae81"), tone("#ffffff", "#e9eed0")],
            );
            c.beginPath();
            c.moveTo(0, 0);
            if (pink) {
              c.bezierCurveTo(-0.64, -0.42, -0.39, -1.18, -0.08, -1);
              c.lineTo(0, -0.89);
              c.lineTo(0.1, -1.01);
              c.bezierCurveTo(0.47, -1.12, 0.57, -0.3, 0, 0);
            } else c.ellipse(0, -0.57, 0.14, 0.53, 0, 0, Math.PI * 2);
            c.fill();
          }
          if (!loose) {
            dot(0, 0, pink ? 0.09 : 0.26, pink ? "#d95779" : "#f5b52d");
            for (let j = 0; j < 15; j++) {
              const a = j * 2.4,
                d = pink ? 0.18 + random() * 0.2 : random() * 0.21;
              const u = Math.sin(a) * d,
                v = Math.cos(a) * d;
              if (pink) {
                c.beginPath();
                c.moveTo(0, 0);
                c.lineTo(u, v);
                c.strokeStyle = "#fff0d6aa";
                c.lineWidth = 0.014;
                c.stroke();
              }
              dot(u, v, 0.029, "#ffdf89");
            }
          }
          c.restore();
        }
        if (pink) {
          for (let i = 0; i < 19; i++) {
            const x = random() * 1200,
              y = 235 + random() * 420 + 120 * Math.sin(x / 380);
            flower(x, y, 4 + random() ** 3 * 24, random() * 6, true);
          }
          for (const [x, y, r] of [
            [215, 566, 53],
            [832, 522, 38],
            [926, 576, 71],
          ])
            flower(x, y, r, x);
        } else {
          c.fillStyle = gradient(
            488,
            640,
            dark ? ["#649461", "#183e33"] : ["#c1df81", "#78af64"],
          );
          c.beginPath();
          c.moveTo(0, 480);
          c.bezierCurveTo(550, 460, 760, 630, 1200, 490);
          c.lineTo(1200, 600);
          c.lineTo(0, 600);
          c.fill();
          for (const [x, y, r] of [
            [225, 435, 14],
            [312, 499, 9],
            [374, 465, 20],
            [715, 522, 10],
            [833, 473, 16],
            [878, 503, 9],
            [1056, 482, 15],
          ]) {
            c.strokeStyle = tone("#668833", "#68875a");
            c.lineWidth = r * 0.11;
            c.beginPath();
            c.moveTo(x - 16, y + 85);
            c.quadraticCurveTo(x - 5, y + 35, x, y);
            c.stroke();
            flower(x, y, r, x);
          }
        }
      }
      if (theme === "Aurora") {
        sky(
          ...(dark
            ? ["#061324", "#0d2347", "#143c57", "#071c31"]
            : ["#f5fcff", "#dceffb", "#b5dded", "#85c7ce"]),
        );
        glow(955, 420, 460, tone("#baa6ff8c", "#6449df75"));
        glow(224, 512, 370, tone("#8affdcac", "#00b79969"));
        if (dark) stars();

        // Incline the rays toward a vanishing point above the frame.
        c.save();
        c.translate(600, -900);
        c.transform(1, 0, 0.22, 1, 0, 0);
        c.translate(-600, 900);
        for (let x = -400; x < 1200; x += 0.5) {
          const u = x + 265;
          const fold = Math.exp(-(((u - 810) / 192) ** 2));
          const edge =
            490 -
            0.154 * u +
            62 * Math.sin(u * 0.0058 - 1.6) +
            fold * (27 * Math.sin(u * 0.022) + 7 * Math.cos(u * 0.046));
          const length = 220 + 85 * Math.sin(u * 0.009 + 1) + 80 * fold;
          const light = c.createLinearGradient(0, edge + 55, 0, edge - length);
          const rim = 55 / (55 + length);
          light.addColorStop(0, "#38ffcf00");
          light.addColorStop(rim * 0.7, "#47efcb28");
          light.addColorStop(rim, tone("#fcfffd", "#afffe2"));
          light.addColorStop(rim + 0.055, tone("#91ffdd", "#43f2be"));
          light.addColorStop(rim + 0.28, tone("#62f6d28c", "#28d7bc72"));
          light.addColorStop(1, "#63bbff00");
          const rays =
            0.9 +
            0.045 * Math.sin(u * 0.31) +
            0.03 * Math.sin(u * 0.72) +
            0.05 * random();
          c.globalAlpha =
            (0.46 + 0.2 * Math.cos(u * 0.009 - 1) + 0.26 * fold) * rays;
          c.fillStyle = light;
          c.fillRect(x, edge - length, 0.5, length + 55);
        }
        c.restore();
      }
      if (theme === "Ember") {
        sky(
          ...(dark
            ? ["#210f1b", "#431925", "#90322a"]
            : ["#fff6ed", "#ffdbc4", "#ff9566"]),
        );
        // A single, diffuse pool of light, without objects or particles.
        glow(810, 730, 615, tone("#ff7733df", "#f44218bd"));
        glow(760, 666, 314, tone("#fff9b8ff", "#ffac46ef"));
        glow(130, 640, 590, tone("#ff929fbf", "#781538ac"));
      }
      const pixels = c.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < pixels.data.length; i += 4) {
        const n = (random() + random() - 1) * 6;
        for (let j = 0; j < 3; j++) pixels.data[i + j] += n;
      }
      c.putImageData(pixels, 0, 0);
      const { art, thumbnail } = palette({ theme, dark });
      await sharp(pixels.data, {
        raw: { width: canvas.width, height: canvas.height, channels: 4 },
      })
        .webp({ quality: 87 })
        .toFile("static" + art);
      const thumb = createCanvas(240, 180);
      thumb.getContext("2d").drawImage(canvas, 0, 0, 240, 180);
      await Bun.write("static" + thumbnail, thumb.toBuffer("image/webp", 90));
    }
  }
}
