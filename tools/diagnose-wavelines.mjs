/**
 * wave-lines WebGL 门禁失配诊断：失配样本的空间分布 + 最差处三渲染器放大图。
 * 用法：node tools/diagnose-wavelines.mjs
 */
import { Resvg } from "@resvg/resvg-js";
import { createCanvas } from "@napi-rs/canvas";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildPackage } from "../src/package.js";
import { getAlgorithm } from "../src/algorithms/index.js";
import { renderSVG } from "../src/renderers/svg.js";
import { renderCanvas } from "../src/renderers/canvas.js";
import { createGLContext, renderWebGL, downsample2x } from "../src/renderers/webgl.js";
import { boxBlurRGBA, sampleCompare } from "../src/gates.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const W = 800;
const SS = 2;

const params = { rows: 40, waves: 5, amplitude: 22, thickness: 5, palette: "nocturne" };
const pack = buildPackage({ algorithm: "wave-lines", seed: 2026, params, render: { target: "svg", width: W, height: W } });
const algo = getAlgorithm("wave-lines");
const ir = algo.generate(pack, { width: W, height: W });

const svg = renderSVG(ir, { width: W, height: W });
const svgPix = new Resvg(svg, { fitTo: { mode: "width", value: W } }).render().pixels;
const canvas = createCanvas(W, W);
const ctx = canvas.getContext("2d");
renderCanvas(ir, ctx, { width: W, height: W });
const canvasPix = ctx.getImageData(0, 0, W, W).data;

let webglPix;
try {
  const glCtx = await createGLContext(W * SS, W * SS);
  const webglHi = renderWebGL(ir, glCtx, { width: W, height: W });
  webglPix = downsample2x(webglHi, W, W);
} catch (e) {
  console.warn(`[diagnose-wavelines] Node 端 WebGL 不可用（browser-only），跳过 WebGL 诊断：${e.message}`);
  process.exit(0);
}

const blur = (pix) => boxBlurRGBA(pix, W, W, 4);
const bSvg = blur(svgPix);
const bGl = blur(webglPix);
const bCa = blur(canvasPix);

// 逐采样失配，输出失配分布直方图（按 32px 网格聚合到画布缩略图）
const cmp = sampleCompare(bSvg, bGl, { width: W, height: W, stride: 4, maxDelta: 24 });
console.log(`SVG vs WebGL: 样本 ${cmp.samples} 失配 ${cmp.mismatched} (${(cmp.rate * 100).toFixed(2)}%) maxDist=${cmp.maxSeen.toFixed(1)}`);

// 最差失配位置：重新扫一遍找 RGB 距离最大的采样点
let worst = { d: 0, x: 0, y: 0 };
for (let y = 0; y < W; y += 4) {
  for (let x = 0; x < W; x += 4) {
    const j = (y * W + x) * 4;
    const d = Math.hypot(bSvg[j] - bGl[j], bSvg[j + 1] - bGl[j + 1], bSvg[j + 2] - bGl[j + 2]);
    if (d > worst.d) worst = { d, x, y };
  }
}
console.log(`最差失配采样点: (${worst.x},${worst.y}) 距离=${worst.d.toFixed(1)}`);

// 失配样本 y 分布（判断是否集中在波峰/波谷/边缘）
const yBuckets = new Array(20).fill(0);
for (let y = 0; y < W; y += 4) {
  for (let x = 0; x < W; x += 4) {
    const j = (y * W + x) * 4;
    const d = Math.hypot(bSvg[j] - bGl[j], bSvg[j + 1] - bGl[j + 1], bSvg[j + 2] - bGl[j + 2]);
    if (d > 24) yBuckets[Math.min(19, Math.floor((y / W) * 20))]++;
  }
}
console.log("失配样本按 y 分布(每 40px 一桶):", yBuckets.join(", "));

// 三渲染器 + 差异放大图
const R = 40;
const scale = 6;
const size = R * 2 * scale;
const out = createCanvas(size, size * 4 + 30);
const octx = out.getContext("2d");
octx.fillStyle = "#888888";
octx.fillRect(0, 0, size, size * 4 + 30);
const crop = (pix) => {
  const c = createCanvas(R * 2, R * 2);
  const cc = c.getContext("2d");
  const img = cc.createImageData(R * 2, R * 2);
  for (let y = 0; y < R * 2; y++) {
    for (let x = 0; x < R * 2; x++) {
      const sx = Math.max(0, Math.min(W - 1, worst.x - R + x));
      const sy = Math.max(0, Math.min(W - 1, worst.y - R + y));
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
const diffCrop = (pa, pb) => {
  const c = createCanvas(R * 2, R * 2);
  const cc = c.getContext("2d");
  const img = cc.createImageData(R * 2, R * 2);
  for (let y = 0; y < R * 2; y++) {
    for (let x = 0; x < R * 2; x++) {
      const sx = Math.max(0, Math.min(W - 1, worst.x - R + x));
      const sy = Math.max(0, Math.min(W - 1, worst.y - R + y));
      const j = (sy * W + sx) * 4;
      const d = Math.hypot(pa[j] - pb[j], pa[j + 1] - pb[j + 1], pa[j + 2] - pb[j + 2]);
      const oj = (y * R * 2 + x) * 4;
      img.data[oj] = 255;
      img.data[oj + 1] = 255;
      img.data[oj + 2] = 255;
      img.data[oj + 3] = Math.min(255, Math.round(d * 2));
    }
  }
  cc.putImageData(img, 0, 0);
  return c;
};
octx.imageSmoothingEnabled = false;
octx.drawImage(crop(svgPix), 0, 0, size, size);
octx.drawImage(crop(webglPix), 0, size + 10, size, size);
octx.drawImage(crop(canvasPix), 0, size * 2 + 20, size, size);
octx.drawImage(diffCrop(bSvg, bGl), 0, size * 3 + 30, size, size);
writeFileSync(join(ROOT, "examples", "diagnose-wavelines.png"), await out.encode("png"));
console.log(`产物: examples/diagnose-wavelines.png  上=SVG  二=WebGL  三=Canvas  下=SVG-WebGL差异  区域=(${worst.x - R},${worst.y - R})±${R}`);
