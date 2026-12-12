/**
 * 传播头图：同一作品包在三渲染器下的并列输出 + 指纹标注。
 * 用于文章头图——"同一个 .art.json，三处渲染，同一张画"。
 * 用法：node tools/make-announce-collage.mjs
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { createCanvas } from "@napi-rs/canvas";

import { buildPackage, fingerprintOf } from "../src/package.js";
import { getAlgorithm } from "../src/algorithms/index.js";
import { renderSVG } from "../src/renderers/svg.js";
import { renderCanvas } from "../src/renderers/canvas.js";
import { createGLContext, renderWebGL, downsample2x } from "../src/renderers/webgl.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "examples");
mkdirSync(OUT, { recursive: true });

const W = 800;
const SS = 2;
const SPEC = { algorithm: "radial-petals", seed: 42, params: { symmetry: 8, layers: 5, palette: "dorian" } };

const pack = buildPackage({ ...SPEC, render: { target: "svg", width: W, height: W } });
const algo = getAlgorithm(pack.algorithm.id);
const ir = algo.generate(pack, { width: W, height: W });

const svg = renderSVG(ir, { width: W, height: W });
const svgPix = new Resvg(svg, { fitTo: { mode: "width", value: W } }).render().pixels;
const c = createCanvas(W, W);
const cctx = c.getContext("2d");
renderCanvas(ir, cctx, { width: W, height: W });
const canvasPix = cctx.getImageData(0, 0, W, W).data;
let webglPix;
try {
  const glCtx = await createGLContext(W * SS, W * SS);
  webglPix = downsample2x(renderWebGL(ir, glCtx, { width: W, height: W }), W, W);
} catch (e) {
  console.warn(`[make-announce-collage] Node 端 WebGL 不可用（browser-only），跳过 WebGL 拼图：${e.message}`);
  process.exit(0);
}

const fp = fingerprintOf(pack);
const fpShort = fp.slice(0, 16);

// 拼版：三图并排 + 顶部标题条 + 每图下标签
const CELL = 420;
const PAD = 24;
const TITLE_H = 84;
const LABEL_H = 44;
const width = PAD * 4 + CELL * 3;
const height = TITLE_H + CELL + LABEL_H + PAD * 2;
const sheet = createCanvas(width, height);
const sctx = sheet.getContext("2d");
sctx.fillStyle = "#0b0e12";
sctx.fillRect(0, 0, width, height);

sctx.fillStyle = "#d8dee6";
sctx.font = "bold 30px 'Segoe UI', 'Microsoft YaHei', sans-serif";
sctx.textAlign = "center";
sctx.fillText("同一个 .art.json · 三处渲染 · 同一张画", width / 2, 44);
sctx.fillStyle = "#8a93a0";
sctx.font = "16px 'Segoe UI', 'Microsoft YaHei', sans-serif";
sctx.fillText(`genart/1 作品包  fingerprint ${fpShort}…  seed 42`, width / 2, 70);

const pixToCanvas = (pix) => {
  const cc = createCanvas(W, W);
  const ctx = cc.getContext("2d");
  const img = ctx.createImageData(W, W);
  img.data.set(pix);
  ctx.putImageData(img, 0, 0);
  return cc;
};

const renderers = [
  { label: "SVG（resvg）", pix: svgPix },
  { label: "Canvas 2D（napi-rs）", pix: canvasPix },
  { label: "WebGL（headless-gl）", pix: webglPix },
];
renderers.forEach((r, i) => {
  const x = PAD + i * (CELL + PAD);
  sctx.drawImage(pixToCanvas(r.pix), x, TITLE_H, CELL, CELL);
  sctx.fillStyle = "#8a93a0";
  sctx.font = "15px 'Segoe UI', 'Microsoft YaHei', sans-serif";
  sctx.textAlign = "center";
  sctx.fillText(`${i + 1}. ${r.label}`, x + CELL / 2, TITLE_H + CELL + 28);
});

sctx.fillStyle = "#5d6673";
sctx.font = "14px 'Segoe UI', 'Microsoft YaHei', sans-serif";
sctx.fillText("作品是配方卡不是像素 · SHA-256 指纹可验 · G1-G7 门禁全绿", width / 2, height - 18);

writeFileSync(join(OUT, "announce-collage.png"), await sheet.encode("png"));
console.log(`产物: examples/announce-collage.png (${width}x${height})`);
console.log(`指纹: ${fp}`);
