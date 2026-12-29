import {
  createCanvas,
  GlobalFonts,
  loadImage,
  type Image,
} from "@napi-rs/canvas";
import { readFile } from "node:fs/promises";
import {
  assets,
  paymentMethods,
  backgroundFor,
  typefaces,
  type Profile,
} from "../pay";

GlobalFonts.registerFromPath(
  "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  "Inter",
);
GlobalFonts.registerFromPath(
  "node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2",
  "Instrument",
);

for (const face of typefaces) {
  if (face.id === "Serif" || face.id === "Grotesk") continue;
  const dir = face.name.toLowerCase().replaceAll(" ", "-");
  GlobalFonts.registerFromPath(
    "node_modules/@fontsource-variable/" +
      dir +
      "/files/" +
      dir +
      "-latin-wght-normal.woff2",
    face.id,
  );
}

const artwork = new Map<string, Promise<Image>>();
function image(path: string) {
  let result = artwork.get(path);
  if (!result) {
    result = readFile("static" + path).then((bytes) =>
      loadImage(
        path.endsWith(".svg")
          ? Buffer.from(
              bytes
                .toString()
                .replace('width="24" height="24"', 'width="420" height="420"'),
            )
          : bytes,
      ),
    );
    artwork.set(path, result);
    result.catch(() => artwork.delete(path));
  }
  return result;
}

export async function renderShare(p: Profile, format: "x" | "og") {
  const methods = paymentMethods(p);
  const { base, ink, paper, art, dark, gradient, filter } = backgroundFor(p);
  const [bg, mark, bunny, ...icons] = await Promise.all([
    gradient ? null : image(art),
    image("/mark.svg"),
    image("/bnuy.webp"),
    ...methods.map((c) => image("/" + c + ".svg")),
  ]);
  const h = format === "x" ? 600 : 630;
  const canvas = createCanvas(1200, h),
    ctx = canvas.getContext("2d");
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 1200, h);
  if (gradient) {
    const fill = ctx.createLinearGradient(0, 0, 0, h);
    fill.addColorStop(0, gradient[0]);
    fill.addColorStop(1, gradient[1]);
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 1200, h);
  } else if (bg) {
    const scale = Math.max(1200 / bg.width, h / bg.height);
    ctx.save();
    ctx.filter = filter;
    ctx.drawImage(
      bg,
      (1200 - bg.width * scale) / 2,
      h - bg.height * scale,
      bg.width * scale,
      bg.height * scale,
    );
    ctx.restore();
  }
  const wash = ctx.createLinearGradient(0, 0, 850, h);
  wash.addColorStop(0, dark ? "#0c0f18ed" : "#ffffffee");
  wash.addColorStop(0.54, base + "ad");
  wash.addColorStop(1, base + "00");
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, 1200, h);
  ctx.translate(0, (h - 600) / 2);
  function circle(x: number, y: number, r: number) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
  }
  function token(icon: Image, x: number, y: number, r: number) {
    ctx.save();
    circle(x, y, r);
    ctx.clip();
    ctx.drawImage(icon, x - r, y - r, 2 * r, 2 * r);
    ctx.restore();
  }
  function coin(
    icon: Image,
    x: number,
    y: number,
    r: number,
    angle: number,
    tilt: number,
  ) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(tilt, 1);
    const depth = r * 0.21;
    const edge = ctx.createLinearGradient(0, -r, 0, r);
    for (const [i, color] of [
      "#e6ecff",
      "#ffffff",
      "#92a1c0",
      "#eef2ff",
      "#71809c",
      "#c5cfe3",
    ].entries())
      edge.addColorStop(i / 5, color);
    ctx.shadowColor = "#12163348";
    ctx.shadowBlur = 42;
    ctx.shadowOffsetY = 25;
    circle(depth, 0, r);
    ctx.fillStyle = edge;
    ctx.fill();
    ctx.shadowColor = "transparent";
    for (let i = depth; i > 0; i -= 2) {
      circle(i, 0, r);
      ctx.fill();
    }
    ctx.strokeStyle = "#26355e36";
    ctx.lineWidth = 1.6;
    for (let a = -1.52; a < 1.53; a += 0.044) {
      const sx = r * Math.cos(a),
        sy = r * Math.sin(a);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + depth, sy);
      ctx.stroke();
    }
    const rim = ctx.createLinearGradient(-r, -r, r, r);
    rim.addColorStop(0, "#fff");
    rim.addColorStop(0.47, "#fafcff");
    rim.addColorStop(1, "#b7c3df");
    circle(0, 0, r);
    ctx.fillStyle = rim;
    ctx.fill();
    token(icon, 0, 0, r * 0.935);
    const sheen = ctx.createLinearGradient(-r, -r, r, r);
    sheen.addColorStop(0, "#ffffffaa");
    sheen.addColorStop(0.46, "#ffffff05");
    sheen.addColorStop(1, "#11143433");
    circle(0, 0, r * 0.94);
    ctx.fillStyle = sheen;
    ctx.fill();
    ctx.strokeStyle = "#ffffffaa";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }
  ctx.save();
  ctx.translate(926, 295);
  ctx.rotate(0.12);
  ctx.shadowColor = "#1c2a5c38";
  ctx.shadowBlur = 35;
  ctx.shadowOffsetY = 24;
  ctx.drawImage(bunny, -201, -201, 402, 402);
  ctx.restore();
  if (icons[0]) coin(icons[0], 770, 413, 75, -0.38, 0.83);
  if (icons[1]) coin(icons[1], 1080, 171, 61, 0.38, 0.84);
  for (const [x, y, r] of [
    [748, 134, 25],
    [713, 169, 10],
    [1093, 365, 15],
    [981, 526, 17],
  ]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = dark ? "#c3d5ff" : "#fff";
    ctx.beginPath();
    ctx.moveTo(0, -r);
    for (let i = 0; i < 4; i++) {
      ctx.quadraticCurveTo(r * 0.08, -r * 0.08, r, 0);
      ctx.rotate(Math.PI / 2);
    }
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = ink;
  ctx.drawImage(mark, 70, 62, 47, 49);
  ctx.font = "700 36px Inter";
  ctx.letterSpacing = "-1.7px";
  ctx.fillText("Bnuy Pay", 130, 100);
  const serif = p.font === "Serif",
    mono = p.font === "Mono";
  const title = "Pay " + p.name;
  let size = serif ? 150 : 118;
  function setTitle() {
    ctx.font =
      (serif ? "400 " : "700 ") +
      size +
      "px " +
      (serif ? "Instrument" : p.font === "Grotesk" ? "Inter" : p.font);
    ctx.wordSpacing = (mono ? 0 : size * 0.065) + "px";
    ctx.letterSpacing = -size * (serif ? 0.027 : 0.055) + "px";
  }
  setTitle();
  while (ctx.measureText(title).width > 618 && size > 30) {
    size--;
    setTitle();
  }
  ctx.fillText(title, 68, 295, 618);
  ctx.wordSpacing = "0px";
  ctx.letterSpacing = "-1.2px";
  ctx.font = "500 37px Inter";
  ctx.globalAlpha = 0.74;
  ctx.fillText(
    new URL(process.env.ORIGIN || "http://localhost:5173").host + "/" + p.slug,
    74,
    363,
    606,
  );
  ctx.globalAlpha = 1;
  let x = 72;
  const compact =
    icons.length > 4 || (icons.length === 4 && methods.join("").length > 13);
  ctx.font = "600 26px Inter";
  ctx.letterSpacing = "-.7px";
  for (const [i, c] of methods.entries()) {
    const label = icons.length > 2 ? c : assets[c][0];
    const w = compact ? 68 : Math.ceil(ctx.measureText(label).width) + 91;
    ctx.save();
    ctx.fillStyle = paper;
    ctx.shadowColor = "#10193922";
    ctx.shadowBlur = 19;
    ctx.shadowOffsetY = 6;
    ctx.beginPath();
    ctx.roundRect(x, 463, w, 68, 34);
    ctx.fill();
    ctx.restore();
    token(icons[i], x + 34, 497, compact ? 26 : 23);
    if (!compact) ctx.fillText(label, x + 68, 506);
    x += w + (compact ? 5 : 12);
  }
  return canvas.encode("png");
}
