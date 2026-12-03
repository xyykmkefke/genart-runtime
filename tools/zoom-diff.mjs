/**
 * 放大镜：找 flow-field 两渲染器差异最大的像素，输出该处 60x60 邻域的双渲染器放大图。
 * 用法：node tools/zoom-diff.mjs
 */
import { Resvg } from "@resvg/resvg-js";
import { createCanvas } from "@napi-rs/canvas";
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPackage } from "../src/package.js";
import { generate } from "../src/algorithms/flow-field.js";
import { renderSVG } from "../src/renderers/svg.js";
import { renderCanvas } from "../src/renderers/canvas.js";

// 产物固定写仓库 examples/：不依赖 cwd（从 tools/ 或任意目录运行都不该 ENOENT/写错位置）
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const W = 800;
const pack = buildPackage({
  algorithm: "flow-field",
  seed: 42,
  params: { curves: 800, steps: 48, stepLen: 3, palette: "dorian" },
  render: { target: "svg", width: 800, height: 800 },
});
const ir = generate(pack, { width: W, height: W });
const svg = renderSVG(ir, { width: W, height: W });
const svgPix = new Resvg(svg, { fitTo: { mode: "width", value: W } }).render().pixels;
const canvas = createCanvas(W, W);
const ctx = canvas.getContext("2d");
renderCanvas(ir, ctx, { width: W, height: W });
const canvasPix = ctx.getImageData(0, 0, W, W).data;

// 找最大差异像素
let best = { d: 0, x: 0, y: 0 };
for (let i = 0; i < W * W; i++) {
  const j = i * 4;
  const dr = svgPix[j] - canvasPix[j];
  const dg = svgPix[j + 1] - canvasPix[j + 1];
  const db = svgPix[j + 2] - canvasPix[j + 2];
  const d = dr * dr + dg * dg + db * db;
  if (d > best.d) best = { d, x: i % W, y: Math.floor(i / W) };
}
console.log(`最大差异像素: (${best.x},${best.y}) RGB距离=${Math.sqrt(best.d).toFixed(1)}`);

// 双渲染器 + 差异，三张 60x60 邻域放大 8x
const R = 30;
const scale = 8;
const size = R * 2 * scale;
const out = createCanvas(size, size * 3 + 20);
const octx = out.getContext("2d");
octx.fillStyle = "#888888";
octx.fillRect(0, 0, size, size * 3 + 20);

const crop = (pix) => {
  const c = createCanvas(R * 2, R * 2);
  const cc = c.getContext("2d");
  const img = cc.createImageData(R * 2, R * 2);
  for (let y = 0; y < R * 2; y++) {
    for (let x = 0; x < R * 2; x++) {
      const sx = Math.max(0, Math.min(W - 1, best.x - R + x));
      const sy = Math.max(0, Math.min(W - 1, best.y - R + y));
      const j = (sy * W + sx) * 4;
      const oj = (y * R * 2 + x) * 4;
      img.data[oj] = pix[j];
      img.data[oj + 1] = pix[j + 1];
      img.data[oj + 2] = pix[j + 2];
      img.data[oj + 3] = 255;
    }
  }
  cc.putImageData(img, 0, 0);
  return c;
};
octx.imageSmoothingEnabled = false;
octx.drawImage(crop(svgPix), 0, 0, size, size);
octx.drawImage(crop(canvasPix), 0, size + 10, size, size);

// 差异图
const dcan = createCanvas(R * 2, R * 2);
const dctx = dcan.getContext("2d");
const dimg = dctx.createImageData(R * 2, R * 2);
for (let y = 0; y < R * 2; y++) {
  for (let x = 0; x < R * 2; x++) {
    const sx = Math.max(0, Math.min(W - 1, best.x - R + x));
    const sy = Math.max(0, Math.min(W - 1, best.y - R + y));
    const j = (sy * W + sx) * 4;
    const dr = svgPix[j] - canvasPix[j];
    const dg = svgPix[j + 1] - canvasPix[j + 1];
    const db = svgPix[j + 2] - canvasPix[j + 2];
    const d = Math.sqrt(dr * dr + dg * dg + db * db);
    const oj = (y * R * 2 + x) * 4;
    dimg.data[oj] = 255;
    dimg.data[oj + 1] = 255;
    dimg.data[oj + 2] = 255;
    dimg.data[oj + 3] = Math.min(255, Math.round(d * 2));
  }
}
dctx.putImageData(dimg, 0, 0);
octx.drawImage(dcan, 0, size * 2 + 20, size, size);

writeFileSync(join(ROOT, "examples", "zoom-diff.png"), await out.encode("png"));
console.log(`产物: examples/zoom-diff.png  上=SVG  中=Canvas  下=差异(白=大差异)  区域=(${best.x - R},${best.y - R})±${R}`);
