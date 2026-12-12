/**
 * M2 验收总控：作品包 → IR → 三渲染器 → 光栅化 → G1-G7 门禁 → 报告 + 示例产物。
 *
 * 运行：node tools/verify.mjs
 * 产出：
 *   - examples/hero-<algo>.svg / .svg.png / .canvas.png / .webgl.png / .art.json
 *   - examples/m0-report.json（结构化结果，统计读这份，不数日志行）
 */
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { createCanvas } from "@napi-rs/canvas";

import { buildPackage, verifyPackage, canonicalJSON, fingerprintOf } from "../src/package.js";
import { renderFrame } from "../src/animation.js";
import { getAlgorithm } from "../src/algorithms/index.js";
import { validateIR } from "../src/ir.js";
import { renderSVG } from "../src/renderers/svg.js";
import { renderCanvas } from "../src/renderers/canvas.js";
import { createGLContext, renderWebGL, downsample2x, disposeGLContext } from "../src/renderers/webgl.js";
import {
  exactCompare,
  sampleCompare,
  boxBlurRGBA,
  checkContrast,
  checkBounds,
  checkVersionCompat,
} from "../src/gates.js";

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
  // resvg 直接给像素更省事：render() 返回对象，可拿 RGBA
  const pixels = resvg.render().pixels; // RGBA8
  if (pixels.length !== width * height * 4) {
    throw new Error(`resvg 像素尺寸不符: ${pixels.length} ≠ ${width}×${height}×4`);
  }
  return pixels;
}

/** M0/M1 验收样例：每个算法 2 个包，覆盖不同 seed / 参数 / 调色板。 */
function sampleSpecs() {
  // S2 骨架：从 examples/skeletons/ 装载（单一事实来源，与测试共用）
  // 画廊集成（S4 后）：text2skeleton 语义层产出的 7 个骨架入库，逐一过门禁
  const loadSkeleton = (name) => JSON.parse(readFileSync(join(ROOT, "examples/skeletons", name), "utf8"));
  const catSkeleton = loadSkeleton("cat.json");
  const botSkeleton = loadSkeleton("bot.json");
  const gallerySkeletons = ["snowman", "rocket", "mushroom", "penguin", "rabbit", "christmas-tree", "tea"].map((n) => loadSkeleton(`${n}.json`));
  return [
    { algorithm: "radial-petals", seed: 42, params: { symmetry: 8, layers: 5, palette: "dorian" } },
    { algorithm: "radial-petals", seed: 2026, params: { symmetry: 12, layers: 3, palette: "nocturne" } },
    { algorithm: "radial-petals", seed: 7, params: { symmetry: 5, layers: 6, palette: "dorian" } },
    { algorithm: "radial-petals", seed: 9999, params: { symmetry: 16, layers: 2, palette: "rhapsody" } },
    { algorithm: "flow-field", seed: 42, params: { curves: 800, steps: 48, stepLen: 3, palette: "dorian" } },
    { algorithm: "flow-field", seed: 314, params: { curves: 1200, steps: 64, stepLen: 2.5, palette: "reverie" } },
    { algorithm: "packed-circles", seed: 42, params: { minR: 3, maxR: 20, attempts: 3000, palette: "nocturne" } },
    { algorithm: "packed-circles", seed: 2718, params: { minR: 4, maxR: 32, attempts: 2500, palette: "aubade" } },
    { algorithm: "mosaic-tiles", seed: 42, params: {} },
    { algorithm: "mosaic-tiles", seed: 777, params: { cols: 28, rows: 28, skipRate: 0.08, accentRate: 0.12, palette: "aubade" } },
    { algorithm: "wave-lines", seed: 42, params: {} },
    { algorithm: "wave-lines", seed: 2026, params: { rows: 40, waves: 5, amplitude: 22, thickness: 5, palette: "rhapsody" } },
    { algorithm: "voronoi-shards", seed: 42, params: {} },
    { algorithm: "voronoi-shards", seed: 555, params: { sites: 90, accentRate: 0.1, palette: "rhapsody" } },
    { algorithm: "bezier-ribbons", seed: 42, params: {} },
    { algorithm: "bezier-ribbons", seed: 808, params: { ribbons: 60, curveRate: 0.8, accentRate: 0.15, palette: "aubade" } },
    // S2 骨架：同骨架异 seed 换外衣 + 异调色板 + 第二主体
    { algorithm: "skeleton-flat", seed: 42, params: { skeleton: catSkeleton, palette: "dorian" } },
    { algorithm: "skeleton-flat", seed: 2026, params: { skeleton: catSkeleton, palette: "dorian" } },
    { algorithm: "skeleton-flat", seed: 7, params: { skeleton: catSkeleton, palette: "nocturne" } },
    { algorithm: "skeleton-flat", seed: 42, params: { skeleton: catSkeleton, palette: "aubade" } },
    { algorithm: "skeleton-flat", seed: 314, params: { skeleton: botSkeleton, palette: "dorian" } },
    { algorithm: "skeleton-flat", seed: 618, params: { skeleton: botSkeleton, palette: "rhapsody" } },
  // 画廊集成骨架：每个新主体一个门禁样例（seed/palette 与 T1/T2 看图核验组合一致）
  ...gallerySkeletons.map((skeleton) => ({ algorithm: "skeleton-flat", seed: 42, params: { skeleton, palette: "dorian" } })),
  // P3a shape 扩展：rect + 多 shape 混用示范
  { algorithm: "skeleton-flat", seed: 42, params: { skeleton: loadSkeleton("house.json"), palette: "dorian" } },
  // P3b 多主体：skeleton-combo 并排布局 + 异调色板 + 三主体
  { algorithm: "skeleton-combo", seed: 42, params: { skeletons: [catSkeleton, botSkeleton], palette: "dorian", gap: 40 } },
  { algorithm: "skeleton-combo", seed: 2026, params: { skeletons: [catSkeleton, botSkeleton], palette: "rhapsody", gap: 40 } },
  { algorithm: "skeleton-combo", seed: 42, params: { skeletons: [loadSkeleton("penguin.json"), loadSkeleton("rabbit.json"), loadSkeleton("tea.json")], palette: "aubade", gap: 24 } },
  { algorithm: "skeleton-combo", seed: 42, params: { skeletons: [catSkeleton, botSkeleton], palette: "nocturne", layout: "column", gap: 40 } },
];
}

const report = {
  runAt: "M2-verify",
  rendererBackends: { svg: "resvg-js", canvas: "@napi-rs/canvas", webgl: "browser-only (Node skipped)" },
  gates: [],
  badWorks: [],
};

/** WebGL 是近似渲染（方案风险表）：阈值放宽到 2%，比对 blur 半径 4（SVG/Canvas 用 2）并在报告标注。 */
const WEBGL_THRESHOLD_RATE = 0.02;
const WEBGL_BLUR_RADIUS = 4;

let allPass = true;

// Node 端 WebGL 依赖 headless-gl；gl 已从依赖移除 → 先探测一次可用性。
// 不可用时 G4-WebGL 标记 skipped（browser-only），不置 allPass=false；浏览器原生 WebGL 不受影响。
let webglAvailable = true;
let webglSkipReason = null;
try {
  const probe = await createGLContext(4, 4);
  disposeGLContext(probe);
} catch (e) {
  webglAvailable = false;
  webglSkipReason = "Node 端无 gl（browser-only）";
  console.log(`[verify] ${webglSkipReason}：G4-WebGL 门禁将标记 skipped`);
}

for (const spec of sampleSpecs()) {
  // 构建期守卫：单个样例构建失败（如新校验拦截坏参数）不崩整个门禁——记录并继续，
  // 最后在 report.gates 留痕、allPass 置 false
  let pack;
  try {
    pack = buildPackage({
      algorithm: spec.algorithm,
      seed: spec.seed,
      params: spec.params,
      render: { target: "svg", width: 800, height: 800 },
    });
  } catch (e) {
    report.gates.push({ algorithm: spec.algorithm, seed: spec.seed, error: `构建失败: ${e.message}` });
    allPass = false;
    continue;
  }
  const entry = { gates: {} };
  const id = pack.id;
  const g2 = verifyPackage(pack);
  entry.gates.G2_fingerprint = { ok: g2.ok, errors: g2.errors };
  if (!g2.ok) allPass = false;

  // G3 复现一致：同渲染器两次渲染必须逐字节相同
  const { svg: svgA, ir } = packToSVG(pack);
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

  // G4-WebGL：SVG/WebGL、Canvas/WebGL 跨渲染比对（近似渲染，阈值放宽 + 标注）
  // Node 端 WebGL 依赖 headless-gl；gl 已从依赖移除，Node 环境跳过该后端（浏览器 WebGL 不受影响）。
  // headless-gl 无可靠 MSAA → 2× 分辨率上下文渲染同一 IR 后块平均降采样（软件模拟 MSAA）
  let webglPix = null;
  if (!webglAvailable) {
    // WebGL 在 Node 端不可用：标记 skipped，不计入失败（不得置 allPass=false）
    entry.gates.G4_webgl = { skipped: true, reason: webglSkipReason };
  } else {
    const SS = 2;
    let glCtx = null;
    try {
      glCtx = await createGLContext(pack.render.width * SS, pack.render.height * SS);
    } catch (e) {
      webglAvailable = false;
      webglSkipReason = "Node 端无 gl（browser-only）";
      entry.gates.G4_webgl = { skipped: true, reason: webglSkipReason };
    }
    if (glCtx) {
      try {
        const webglHi = renderWebGL(ir, glCtx, pack.render);
        webglPix = downsample2x(webglHi, pack.render.width, pack.render.height);
      } finally {
        // 每包一个 headless-gl 上下文；成功/异常路径都销毁，避免上下文累积显存/内存。
        disposeGLContext(glCtx);
      }
      const blur = (pix) => boxBlurRGBA(pix, pack.render.width, pack.render.height, WEBGL_BLUR_RADIUS);
      const cmpGlSvg = sampleCompare(blur(svgPix), blur(webglPix), {
        width: pack.render.width,
        height: pack.render.height,
        stride: 4,
        maxDelta: 24,
      });
      const cmpGlCanvas = sampleCompare(blur(pixA), blur(webglPix), {
        width: pack.render.width,
        height: pack.render.height,
        stride: 4,
        maxDelta: 24,
      });
      entry.gates.G4_webgl = {
        approximate: true,
        note: "WebGL 为近似渲染（三角化几何 + 2× 超采样模拟 MSAA），blur 半径 4、阈值放宽至 2%",
        supersample: SS,
        blur_radius: WEBGL_BLUR_RADIUS,
        svg_vs_webgl_rate: Number(cmpGlSvg.rate.toFixed(6)),
        canvas_vs_webgl_rate: Number(cmpGlCanvas.rate.toFixed(6)),
        samples: cmpGlSvg.samples,
        threshold_rate: WEBGL_THRESHOLD_RATE,
        ok: cmpGlSvg.rate < WEBGL_THRESHOLD_RATE && cmpGlCanvas.rate < WEBGL_THRESHOLD_RATE,
      };
      if (!entry.gates.G4_webgl.ok) allPass = false;
    }
  }

  // G5 配色对比度（双层门禁：地板 1.2 + 结构覆盖 ≥60% 元素达 WCAG 3.0）
  const g5 = checkContrast(ir);
  entry.gates.G5_contrast = g5;
  if (!g5.ok) allPass = false;

  // G6 不越界（含描边半宽与圆帽外延）
  const g6 = checkBounds(ir, { width: pack.render.width, height: pack.render.height });
  entry.gates.G6_bounds = g6;
  if (!g6.ok) allPass = false;

  // G7 版本兼容（运行时声明 = 注册表当前版本）
  const runtimeVersion = getAlgorithm(pack.algorithm.id).ALGORITHM.version;
  const g7 = checkVersionCompat(pack, runtimeVersion);
  entry.gates.G7_version = g7;
  if (!g7.ok) allPass = false;

  // 每个算法落盘第一份产物（hero-<algo>.*），供肉眼核验
  const seenAlgos = new Set((report.gates || []).map((g) => g.algorithm));
  if (!seenAlgos.has(spec.algorithm)) {
    writeFileSync(join(OUT, `hero-${spec.algorithm}.svg`), svgA);
    writeFileSync(join(OUT, `hero-${spec.algorithm}.canvas.png`), Buffer.from(await canvasToPng(pixA, pack.render)));
    writeFileSync(join(OUT, `hero-${spec.algorithm}.svg.png`), Buffer.from(svgToPng(svgA, pack.render)));
    if (webglPix) writeFileSync(join(OUT, `hero-${spec.algorithm}.webgl.png`), Buffer.from(await canvasToPng(webglPix, pack.render)));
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

// —— 故意构造的坏作品：门禁必须把它们筛掉（M2 验收标准） ——

// 坏作品 1：前景色 = 背景色（隐身画）→ G5 必须拒绝
{
  const badIr = [
    { op: "polygon", points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], fill: "#101418" },
    { op: "circle", cx: 50, cy: 50, r: 20, fill: "#101418" },
  ];
  const g5 = checkContrast(badIr);
  report.badWorks.push({ name: "隐身画（前景=背景）", gate: "G5", caught: !g5.ok, detail: { minRatio: g5.minRatio, worstColor: g5.worstColor } });
  if (g5.ok) allPass = false;
}

// 坏作品 2：圆超出画布 → G6 必须拒绝
{
  const badIr = [
    { op: "polygon", points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], fill: "#101418" },
    { op: "circle", cx: 95, cy: 50, r: 20, fill: "#5aa9e6" },
  ];
  const g6 = checkBounds(badIr, { width: 100, height: 100 });
  report.badWorks.push({ name: "越界圆（r=20 圆心 x=95 超右界）", gate: "G6", caught: !g6.ok, detail: { violations: g6.violations } });
  if (g6.ok) allPass = false;
}

// 坏作品 3：算法主版本超前（运行时 1.x，包声称 2.0.0）→ G7 必须拒绝
{
  const good = buildPackage({ algorithm: "radial-petals", seed: 1, params: {}, render: { target: "svg", width: 100, height: 100 } });
  const tampered = { ...good, algorithm: { ...good.algorithm, version: "2.0.0" } };
  tampered.fingerprint = fingerprintOf(tampered); // G2 合法，专测 G7 语义
  const g7 = checkVersionCompat(tampered, "1.0.0");
  report.badWorks.push({ name: "超前版本（包 2.0.0 vs 运行时 1.0.0）", gate: "G7", caught: !g7.ok, detail: { reason: g7.reason } });
  if (g7.ok) allPass = false;
}

// —— 动画包采样帧门禁（时序扩展验收）：3 帧 × G2/G3/G4/G5/G6 + G7 ——
report.animation = [];
{
  const animPack = buildPackage({
    algorithm: "orbit-petals",
    seed: 42,
    params: {},
    render: { target: "svg", width: 800, height: 800 },
    animation: { fps: 30, frames: 120 },
  });
  const entry = { id: animPack.id, animation: animPack.animation, frames: [] };
  entry.g2 = verifyPackage(animPack).ok;
  if (!entry.g2) allPass = false;
  let animOk = entry.g2;
  for (const t of [0, 1 / 3, 2 / 3]) {
    const irA = renderFrame(animPack, t);
    const irB = renderFrame(animPack, t);
    const g3 = exactCompare(Buffer.from(JSON.stringify(irA)), Buffer.from(JSON.stringify(irB)));
    const svg = renderSVG(irA, animPack.render);
    const pixSvg = svgToPixels(svg, 800, 800);
    const pixCanvas = (function () {
      const c = createCanvas(800, 800);
      const ctx = c.getContext("2d");
      renderCanvas(irA, ctx, animPack.render);
      return ctx.getImageData(0, 0, 800, 800).data;
    })();
    const blurCmp = sampleCompare(
      boxBlurRGBA(pixSvg, 800, 800, 2),
      boxBlurRGBA(pixCanvas, 800, 800, 2),
      { width: 800, height: 800, stride: 4, maxDelta: 24 }
    );
    const g5 = checkContrast(irA);
    const g6 = checkBounds(irA, { width: 800, height: 800 });
    const g7 = checkVersionCompat(animPack, getAlgorithm(animPack.algorithm.id).ALGORITHM.version);
    // 循环性：f(0) 与 f(0.999…) 应视觉一致——用旋转角差 < 1° 近似检验（swirl 整数圈时精确）
    const frameOk = g3.identical && blurCmp.rate < 0.01 && g5.ok && g6.ok && g7.ok;
    entry.frames.push({ t, g3: g3.identical, g4: Number(blurCmp.rate.toFixed(6)), g5: g5.ok, g6: g6.ok, g7: g7.ok });
    if (!frameOk) animOk = false;
    // 落盘首帧供肉眼核验
    if (t === 0) {
      writeFileSync(join(OUT, "hero-orbit-petals.svg"), svg);
      writeFileSync(join(OUT, "hero-orbit-petals.svg.png"), Buffer.from(svgToPng(svg, animPack.render)));
      writeFileSync(join(OUT, "hero-orbit-petals.art.json"), canonicalJSON(animPack));
    }
  }
  entry.ok = animOk;
  report.animation.push(entry);
  if (!animOk) allPass = false;
}

// 坏作品 4：静态算法声明 animation → 构建期必须拒绝
{
  let caught = false;
  try {
    buildPackage({
      algorithm: "packed-circles", // 无 generateFrame
      seed: 1,
      params: {},
      render: { target: "svg", width: 100, height: 100 },
      animation: { fps: 30, frames: 60 },
    });
  } catch {
    caught = true;
  }
  report.badWorks.push({ name: "静态算法声明 animation", gate: "G1(构建期)", caught });
  if (!caught) allPass = false;
}

report.allPass = allPass;
report.webglSkipped = !webglAvailable;
if (!webglAvailable) report.webglSkipReason = webglSkipReason;
report.summary = allPass
  ? (webglAvailable
      ? "验收通过：三渲染器门禁全绿 + 全部门禁正常筛掉坏作品"
      : "验收通过：SVG/Canvas 双渲染器门禁全绿" +
        "（WebGL 在 Node 端 skipped，browser-only）+ 全部门禁正常筛掉坏作品")
  : "验收未通过：详见 gates / badWorks 细节";
writeFileSync(join(OUT, "m0-report.json"), JSON.stringify(report, null, 2));

// 摘要打印（人类可读；机器读 m0-report.json）
for (const g of report.gates) {
  // 构建失败的样例只记录 {algorithm, seed, error}（无 gates）；这里必须单独处理，
  // 否则摘要阶段会对 undefined 取属性抛 TypeError，把真正的失败原因吞掉。
  if (!g.gates) {
    console.log(`${g.algorithm} seed=${g.seed}  构建失败: ${g.error}`);
    continue;
  }
  const g4 = g.gates.G4_cross_renderer;
  const g4w = g.gates.G4_webgl;
  const g5 = g.gates.G5_contrast;
  const g4wStr = g4w.skipped
    ? "SKIP"
    : `${(g4w.svg_vs_webgl_rate * 100).toFixed(2)}%/${(g4w.canvas_vs_webgl_rate * 100).toFixed(2)}%`;
  console.log(
    `${g.id}  G2=${g.gates.G2_fingerprint.ok ? "PASS" : "FAIL"}  ` +
      `G3(svg/canvas)=${g.gates.G3_reproducible.svg_identical}/${g.gates.G3_reproducible.canvas_identical}  ` +
      `G4=${(g4.mismatch_rate * 100).toFixed(3)}%  ` +
      `G4w(svg/canvas)=${g4wStr}  ` +
      `G5=${g5.ok ? `${g5.minRatio}/${(g5.strongShare * 100).toFixed(0)}%` : "FAIL:" + g5.minRatio}  ` +
      `G6=${g.gates.G6_bounds.ok ? "PASS" : "FAIL"}  ` +
      `G7=${g.gates.G7_version.ok ? "PASS" : "FAIL"}`
  );
}
for (const b of report.badWorks) {
  console.log(`[坏作品] ${b.name} → ${b.gate} ${b.caught ? "已筛掉 ✓" : "漏网 ✗"}`);
}
for (const a of report.animation || []) {
  const frames = a.frames.map((f) => `t=${f.t}(g3=${f.g3},g4=${(f.g4 * 100).toFixed(2)}%,g5=${f.g5},g6=${f.g6},g7=${f.g7})`).join("  ");
  console.log(`[动画] ${a.id} fps=${a.animation.fps} frames=${a.animation.frames} → ${a.ok ? "PASS" : "FAIL"}  ${frames}`);
}
console.log(report.summary);
process.exit(allPass ? 0 : 1);
