/**
 * 超采样假设验证：2x 渲染 → 2x2 块平均 → 比对。
 * 用法：node tools/test-supersample.mjs
 */
import { Resvg } from "@resvg/resvg-js";
import { createCanvas } from "@napi-rs/canvas";
import { buildPackage } from "../src/package.js";
import { generate } from "../src/algorithms/flow-field.js";
import { renderSVG } from "../src/renderers/svg.js";
import { renderCanvas } from "../src/renderers/canvas.js";
import { sampleCompare, boxBlurRGBA } from "../src/gates.js";

const W = 800;
const SS = 2; // 超采样倍数
const pack = buildPackage({
  algorithm: "flow-field",
  seed: 42,
  params: { curves: 800, steps: 48, stepLen: 3, palette: "dorian" },
  render: { target: "svg", width: 800, height: 800 },
});
const ir = generate(pack, { width: W, height: W });

// SVG 2x
const svg = renderSVG(ir, { width: W, height: W });
const svgHi = new Resvg(svg, { fitTo: { mode: "width", value: W * SS } }).render().pixels;

// Canvas 2x（ctx.scale 后仍按 800 逻辑坐标画）
const canvasHi = createCanvas(W * SS, W * SS);
const ctxHi = canvasHi.getContext("2d");
ctxHi.scale(SS, SS);
renderCanvas(ir, ctxHi, { width: W, height: W });
const canvasHiPix = ctxHi.getImageData(0, 0, W * SS, W * SS).data;

function downsample2x(pix, w, h) {
  // w,h 为高分辨率尺寸；输出 (w/2)x(h/2)
  const ow = w / 2;
  const oh = h / 2;
  const out = new Uint8Array(ow * oh * 4);
  for (let y = 0; y < oh; y++) {
    for (let x = 0; x < ow; x++) {
      for (let c = 0; c < 4; c++) {
        const j00 = ((y * 2) * w + x * 2) * 4 + c;
        const j01 = j00 + 4;
        const j10 = (y * 2 + 1) * w * 4 + x * 2 * 4 + c;
        const j11 = j10 + 4;
        out[(y * ow + x) * 4 + c] = Math.round((pix[j00] + pix[j01] + pix[j10] + pix[j11]) / 4);
      }
    }
  }
  return out;
}

const svgLo = downsample2x(svgHi, W * SS, W * SS);
const canvasLo = downsample2x(canvasHiPix, W * SS, W * SS);

console.log("== 超采样 2x 后比对（800x800 逻辑分辨率） ==");
const strict = sampleCompare(svgLo, canvasLo, { width: W, height: W, stride: 4, maxDelta: 24 });
console.log(`无 blur  strict: ${(strict.rate * 100).toFixed(3)}%  max=${strict.maxSeen.toFixed(1)}  (${strict.mismatched}/${strict.samples})`);
for (const r of [1, 2]) {
  const cmp = sampleCompare(boxBlurRGBA(svgLo, W, W, r), boxBlurRGBA(canvasLo, W, W, r), { width: W, height: W, stride: 4, maxDelta: 24 });
  console.log(`blur${r}      : ${(cmp.rate * 100).toFixed(3)}%  max=${cmp.maxSeen.toFixed(1)}  (${cmp.mismatched}/${cmp.samples})`);
}

// 顺带验证 packed-circles / radial-petals 在超采样下也稳定
import { getAlgorithm } from "../src/algorithms/index.js";
for (const algoId of ["radial-petals", "packed-circles"]) {
  const p2 = buildPackage({
    algorithm: algoId,
    seed: 42,
    params: algoId === "radial-petals" ? { symmetry: 8, layers: 5, palette: "dorian" } : { minR: 3, maxR: 20, attempts: 3000, palette: "nocturne" },
    render: { target: "svg", width: 800, height: 800 },
  });
  const ir2 = getAlgorithm(algoId).generate(p2, p2.render);
  const svgHi2 = new Resvg(renderSVG(ir2, p2.render), { fitTo: { mode: "width", value: W * SS } }).render().pixels;
  const c2 = createCanvas(W * SS, W * SS);
  const cx2 = c2.getContext("2d");
  cx2.scale(SS, SS);
  renderCanvas(ir2, cx2, p2.render);
  const cmp = sampleCompare(downsample2x(svgHi2, W * SS, W * SS), downsample2x(cx2.getImageData(0, 0, W * SS, W * SS).data, W * SS, W * SS), { width: W, height: W, stride: 4, maxDelta: 24 });
  console.log(`${algoId.padEnd(15)}: 无blur ${(cmp.rate * 100).toFixed(3)}%  max=${cmp.maxSeen.toFixed(1)}`);
}
