/**
 * M0 验收总控：作品包 → IR → 双渲染器 → 光栅化 → 门禁 → 报告 + 示例产物。
 *
 * 运行：node tools/verify.mjs
 * 产出：
 *   - examples/<id>.svg / <id>.canvas.png / <id>.svg.png
 *   - examples/m0-report.json（结构化结果，统计读这份，不数日志行）
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { createCanvas } from "@napi-rs/canvas";

import { buildPackage, verifyPackage, canonicalJSON } from "../src/package.js";
import { getAlgorithm } from "../src/algorithms/index.js";
import { validateIR } from "../src/ir.js";
import { renderSVG } from "../src/renderers/svg.js";
import { renderCanvas } from "../src/renderers/canvas.js";
import { exactCompare, sampleCompare, boxBlurRGBA } from "../src/gates.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "examples");
mkdirSync(OUT, { recursive: true });

/** 渲染一个作品包为 SVG 字符串（完整链路：注册表取算法 → IR → 渲染）。 */
function packToSVG(pack) {
  const algo = getAlgorithm(pack.algorithm.id);
  algo.validateParams(pack.params);
  const ir = algo.generate(pack, pack.render);
  validateIR(ir, pack.render);
  return { svg: renderSVG(ir, pack.render), ir };
}

/** 渲染一个作品包为 RGBA 像素（Canvas 后端）。 */
function packToPixels(pack) {
  const ir = getAlgorithm(pack.algorithm.id).generate(pack, pack.render);
  validateIR(ir, pack.render);
  const { width, height } = pack.render;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  renderCanvas(ir, ctx, pack.render);
  return ctx.getImageData(0, 0, width, height).data;
}

/** SVG 字符串光栅化为 RGBA 像素（resvg）。 */
function svgToPixels(svg, width, height) {
  const resvg = new Resvg(svg, { fitTo: { mode: "width", value: width } });
  const png = resvg.render().asPng();
  // resvg 直接给像素更省事：render() 返回对象，可拿 RGBA
  const raster = resvg.render();
  const pixels = raster.pixels; // RGBA8
  void png;
  if (pixels.length !== width * height * 4) {
    throw new Error(`resvg 像素尺寸不符: ${pixels.length} ≠ ${width}×${height}×4`);
  }
  return pixels;
}

/** M0/M1 验收样例：每个算法 2 个包，覆盖不同 seed / 参数 / 调色板。 */
function sampleSpecs() {
  return [
    { algorithm: "radial-petals", seed: 42, params: { symmetry: 8, layers: 5, palette: "dorian" } },
    { algorithm: "radial-petals", seed: 2026, params: { symmetry: 12, layers: 3, palette: "nocturne" } },
    { algorithm: "radial-petals", seed: 7, params: { symmetry: 5, layers: 6, palette: "dorian" } },
    { algorithm: "radial-petals", seed: 9999, params: { symmetry: 16, layers: 2, palette: "nocturne" } },
    { algorithm: "flow-field", seed: 42, params: { curves: 800, steps: 48, stepLen: 3, palette: "dorian" } },
    { algorithm: "flow-field", seed: 314, params: { curves: 1200, steps: 64, stepLen: 2.5, palette: "nocturne" } },
    { algorithm: "packed-circles", seed: 42, params: { minR: 3, maxR: 20, attempts: 3000, palette: "nocturne" } },
    { algorithm: "packed-circles", seed: 2718, params: { minR: 4, maxR: 32, attempts: 2500, palette: "dorian" } },
  ];
}

const report = {
  runAt: "M1-verify",
  rendererBackends: { svg: "resvg-js", canvas: "@napi-rs/canvas" },
  gates: [],
};

let allPass = true;

for (const spec of sampleSpecs()) {
  const pack = buildPackage({
    algorithm: spec.algorithm,
    seed: spec.seed,
    params: spec.params,
    render: { target: "svg", width: 800, height: 800 },
  });
  const entry = { gates: {} };
  const id = pack.id;
  const g2 = verifyPackage(pack);
  entry.gates.G2_fingerprint = { ok: g2.ok, errors: g2.errors };
  if (!g2.ok) allPass = false;

  // G3 复现一致：同渲染器两次渲染必须逐字节相同
  const svgA = packToSVG(pack).svg;
  const svgB = packToSVG(pack).svg;
  const svgTwice = exactCompare(Buffer.from(svgA), Buffer.from(svgB));
  const pixA = packToPixels(pack);
  const pixB = packToPixels(pack);
  const canvasTwice = exactCompare(pixA, pixB);
  entry.gates.G3_reproducible = {
    svg_identical: svgTwice.identical,
    canvas_identical: canvasTwice.identical,
    canvas_diff_bytes: canvasTwice.diffBytes,
  };
  if (!svgTwice.identical || !canvasTwice.identical) allPass = false;

  // G4 跨渲染一致：SVG 光栅 vs Canvas 光栅。
  // 双指标如实呈现：strict（逐点）与 blur=2（AA 不敏感，门禁判据）。
  const svgPix = svgToPixels(svgA, pack.render.width, pack.render.height);
  const strict = sampleCompare(svgPix, pixA, {
    width: pack.render.width,
    height: pack.render.height,
    stride: 4,
    maxDelta: 24,
  });
  const blurR = 2;
  const cmp = sampleCompare(boxBlurRGBA(svgPix, pack.render.width, pack.render.height, blurR), boxBlurRGBA(pixA, pack.render.width, pack.render.height, blurR), {
    width: pack.render.width,
    height: pack.render.height,
    stride: 4,
    maxDelta: 24,
  });
  entry.gates.G4_cross_renderer = {
    metric: "box-blur r=2 后 stride=4 采样，RGB 距离 > 24 判不一致",
    blur_radius: blurR,
    samples: cmp.samples,
    mismatched: cmp.mismatched,
    mismatch_rate: Number(cmp.rate.toFixed(6)),
    max_distance_seen: Number(cmp.maxSeen.toFixed(2)),
    strict_rate: Number(strict.rate.toFixed(6)),
    strict_max_distance: Number(strict.maxSeen.toFixed(2)),
    threshold_rate: 0.01,
    ok: cmp.rate < 0.01,
  };
  if (cmp.rate >= 0.01) allPass = false;

  // 每个算法落盘第一份三件套（hero-<algo>.*），供肉眼核验
  const seenAlgos = new Set((report.gates || []).map((g) => g.algorithm));
  if (!seenAlgos.has(spec.algorithm)) {
    writeFileSync(join(OUT, `hero-${spec.algorithm}.svg`), svgA);
    writeFileSync(join(OUT, `hero-${spec.algorithm}.canvas.png`), Buffer.from(await canvasToPng(pixA, pack.render)));
    writeFileSync(join(OUT, `hero-${spec.algorithm}.svg.png`), Buffer.from(svgToPng(svgA, pack.render)));
    writeFileSync(join(OUT, `hero-${spec.algorithm}.art.json`), canonicalJSON(pack));
  }

  report.gates.push({ algorithm: spec.algorithm, id, gates: entry.gates });
}

// —— 产物落盘辅助 ——
function svgToPng(svg, render) {
  const resvg = new Resvg(svg, { fitTo: { mode: "width", value: render.width } });
  return resvg.render().asPng();
}
async function canvasToPng(pixels, render) {
  const canvas = createCanvas(render.width, render.height);
  const ctx = canvas.getContext("2d");
  const imgData = ctx.createImageData(render.width, render.height);
  imgData.data.set(pixels);
  ctx.putImageData(imgData, 0, 0);
  return canvas.encode("png");
}

report.allPass = allPass;
report.summary = allPass
  ? "验收通过：同包双次渲染逐字节一致，跨渲染器采样误差 < 1%"
  : "验收未通过：详见 gates 细节";
writeFileSync(join(OUT, "m0-report.json"), JSON.stringify(report, null, 2));

// 摘要打印（人类可读；机器读 m0-report.json）
for (const g of report.gates) {
  const g4 = g.gates.G4_cross_renderer;
  console.log(
    `${g.id}  G2=${g.gates.G2_fingerprint.ok ? "PASS" : "FAIL"}  ` +
      `G3(svg/canvas)=${g.gates.G3_reproducible.svg_identical}/${g.gates.G3_reproducible.canvas_identical}  ` +
      `G4 误差率=${(g4.mismatch_rate * 100).toFixed(3)}% (严格 ${(g4.strict_rate * 100).toFixed(1)}%) (${g4.mismatched}/${g4.samples}) 最大距离=${g4.max_distance_seen}`
  );
}
console.log(report.summary);
process.exit(allPass ? 0 : 1);
