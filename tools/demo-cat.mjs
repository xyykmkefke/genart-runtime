/**
 * S1 示范猫：手写 IR 承载具象图形的可行性验证（方向「可验证文生图」路线 A）。
 *
 * 核心问题：genart/1 的 IR（circle/polygon/path，fill/stroke 双模式）能不能画出
 * "一只具体的猫" 而不只是抽象图案？
 *
 * 做法：
 * - 固定坐标手写一只坐姿橘猫（扁平插画风格，夜色背景），**零随机**——
 *   确定性契约允许"零随机"，坐标即数据；
 * - 部件按「骨架式数据 → 指令装配」组织（parts 对象 + 装配函数），这是 S2
 *   骨架 schema 的设计输入：语义层将来只需要填 parts，装配由骨架算法负责；
 * - 渲染走生产链路：validateIR → 三渲染器 → resvg 光栅化；
 * - 门禁跑 G3（复现）/ G4（跨渲染，SVG vs Canvas 1% / vs WebGL 2%）/
 *   G5（对比度）/ G6（不越界）——具象图形必须过与抽象作品相同的质检。
 *
 * 运行：node tools/demo-cat.mjs
 * 产出：examples/demo-cat.svg / .svg.png / .canvas.png / .webgl.png / demo-cat-report.json
 */
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { createCanvas } from "@napi-rs/canvas";

import { validateIR } from "../src/ir.js";
import { renderSVG } from "../src/renderers/svg.js";
import { renderCanvas } from "../src/renderers/canvas.js";
import { createGLContext, renderWebGL, downsample2x } from "../src/renderers/webgl.js";
import {
  sampleCompare,
  boxBlurRGBA,
  checkContrast,
  checkBounds,
} from "../src/gates.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "examples");
const SIZE = 800;
const RENDER = { target: "svg", width: SIZE, height: SIZE };

// ————— 调色（全部对深色背景高对比，G5 设计前提） —————
const C = {
  bg: "#1e2438", // 夜色深蓝
  fur: "#f0a35e", // 橘猫主色
  furDark: "#c9752e", // 条纹/尾环
  cream: "#f7e3c9", // 胸毛/口鼻/爪/尾尖
  innerEar: "#e77e64",
  eye: "#ffd97a",
  pupil: "#6b4423", // 注意：不能太黑——G5 对背景地板 1.2，深瞳在深背景上会"隐身"
  highlight: "#ffffff",
  nose: "#d96a5f",
  line: "#8a5433",
};

/** 右半镜像：x → 800 - x。 */
const mx = (x) => SIZE - x;
const P = (x, y) => ({ x, y });
/** fill-only 闭合 path。 */
const shape = (segments, fill, extra = {}) => ({ op: "path", segments, fill, closed: true, ...extra });
/** stroke-only path。 */
const stroke = (segments, color, width, extra = {}) => ({
  op: "path",
  segments,
  stroke: color,
  stroke_width: width,
  linecap: "round",
  linejoin: "round",
  ...extra,
});

// ————— 骨架式部件数据（S2 schema 设计输入：语义层只需填这里） —————
const parts = {
  head: { cx: 400, cy: 300, r: 170 },
  ears: {
    leftOuter: [P(272, 190), P(305, 72), P(390, 148)],
    leftInner: [P(290, 150), P(310, 92), P(355, 140)],
  },
  body: {
    // 上缘埋进头圆（头底 y≈470 > 445），下缘平底 y=700
    outline: [
      { c: "M", x: 305, y: 445 },
      { c: "Q", cx: 285, cy: 640, x: 330, y: 700 },
      { c: "L", x: 470, y: 700 },
      { c: "Q", cx: 515, cy: 640, x: 495, y: 445 },
    ],
    stripes: [
      { x1: 306, y1: 505, x2: 340, y2: 500 },
      { x1: 304, y1: 558, x2: 336, y2: 554 },
    ],
  },
  tail: {
    path: [
      { c: "M", x: 495, y: 655 },
      { c: "Q", cx: 655, cy: 668, x: 672, y: 550 },
      { c: "Q", cx: 688, cy: 455, x: 600, y: 452 },
    ],
    width: 36,
    // 环与尾尖 = 沿尾巴路径的子段（与尾巴同宽），不是横贴的胶囊——
    // 子段端点取贝塞尔插值点，控制点顺路径走向，保证盖在尾巴上
    rings: [
      { seg: [{ c: "M", x: 651, y: 606 }, { c: "Q", cx: 661, cy: 588, x: 668, y: 568 }] },
      { seg: [{ c: "M", x: 674, y: 524 }, { c: "Q", cx: 673, cy: 510, x: 670, y: 495 }] },
    ],
    tip: { seg: [{ c: "M", x: 637, y: 459 }, { c: "Q", cx: 618, cy: 450, x: 600, y: 452 }] },
  },
  bib: {
    // 下缘收在腿顶（y=560）之上，避免在两腿间隙垂出奶白小 tab
    outline: [
      { c: "M", x: 345, y: 455 },
      { c: "Q", cx: 330, cy: 528, x: 355, y: 550 },
      { c: "L", x: 445, y: 550 },
      { c: "Q", cx: 470, cy: 528, x: 455, y: 455 },
    ],
  },
  legs: [
    { x1: 330, x2: 390, top: 560, bottom: 715 },
    { x1: 410, x2: 470, top: 560, bottom: 715 },
  ],
  muzzle: {
    outline: [
      { c: "M", x: 350, y: 322 },
      { c: "Q", cx: 400, cy: 306, x: 450, y: 322 },
      { c: "Q", cx: 478, cy: 352, x: 440, y: 382 },
      { c: "Q", cx: 400, cy: 398, x: 360, y: 382 },
      { c: "Q", cx: 322, cy: 352, x: 350, y: 322 },
    ],
  },
  eyes: { y: 282, r: 25, pupilR: 13, hlR: 5, x: [322, 478] },
  nose: [P(384, 332), P(416, 332), P(400, 350)],
  mouth: {
    philtrum: [
      { c: "M", x: 400, y: 350 },
      { c: "L", x: 400, y: 365 },
    ],
    omega: [
      { c: "M", x: 372, y: 376 },
      { c: "Q", cx: 386, cy: 392, x: 400, y: 366 },
      { c: "Q", cx: 414, cy: 392, x: 428, y: 376 },
    ],
    width: 5,
  },
  whiskers: [
    { x1: 295, y1: 318, x2: 175, y2: 306 },
    { x1: 293, y1: 338, x2: 168, y2: 338 },
    { x1: 295, y1: 358, x2: 175, y2: 370 },
  ],
  blush: { y: 345, r: 16, opacity: 0.5, x: [300, 500] },
  foreheadStripes: [
    { x1: 400, y1: 140, x2: 400, y2: 185 },
    { x1: 368, y1: 148, x2: 372, y2: 190 },
    { x1: 432, y1: 148, x2: 428, y2: 190 },
  ],
};

// ————— 装配：骨架 → IR 指令（绘制顺序 = 图层顺序） —————
function catIR() {
  const ir = [];
  // 背景（G5 以首指令 fill 为背景基准）
  ir.push({ op: "polygon", points: [P(0, 0), P(800, 0), P(800, 800), P(0, 800)], fill: C.bg });

  // 尾巴（最底层，绕到身体右侧再卷回）
  ir.push(stroke(parts.tail.path, C.fur, parts.tail.width));
  for (const ring of parts.tail.rings) {
    ir.push(stroke(ring.seg, C.furDark, parts.tail.width));
  }
  ir.push(stroke(parts.tail.tip.seg, C.cream, parts.tail.width));

  // 身体 + 侧条纹
  ir.push(shape(parts.body.outline, C.fur));
  for (const s of parts.body.stripes) {
    ir.push(stroke([{ c: "M", x: s.x1, y: s.y1 }, { c: "L", x: s.x2, y: s.y2 }], C.furDark, 12));
    ir.push(stroke([{ c: "M", x: mx(s.x1), y: s.y1 }, { c: "L", x: mx(s.x2), y: s.y2 }], C.furDark, 12));
  }

  // 胸毛（顶缘埋进头圆下）
  ir.push(shape(parts.bib.outline, C.cream));

  // 腿 + 爪
  for (const leg of parts.legs) {
    ir.push(
      shape(
        [
          { c: "M", x: leg.x1, y: leg.top },
          { c: "L", x: leg.x1, y: leg.bottom - 15 },
          { c: "Q", cx: leg.x1, cy: leg.bottom, x: leg.x1 + 15, y: leg.bottom },
          { c: "L", x: leg.x2 - 15, y: leg.bottom },
          { c: "Q", cx: leg.x2, cy: leg.bottom, x: leg.x2, y: leg.bottom - 15 },
          { c: "L", x: leg.x2, y: leg.top },
        ],
        C.fur
      )
    );
    ir.push(
      shape(
        [
          { c: "M", x: leg.x1, y: 690 },
          { c: "L", x: leg.x1, y: 706 },
          { c: "Q", cx: leg.x1, cy: 715, x: leg.x1 + 12, y: 715 },
          { c: "L", x: leg.x2 - 12, y: 715 },
          { c: "Q", cx: leg.x2, cy: 715, x: leg.x2, y: 706 },
          { c: "L", x: leg.x2, y: 690 },
        ],
        C.cream
      )
    );
  }

  // 头
  ir.push({ op: "circle", cx: parts.head.cx, cy: parts.head.cy, r: parts.head.r, fill: C.fur });

  // 耳（画在头之前会被头圆压掉耳底——这里在头之后画，底边伸入头圆即可）
  // 注：耳底角按设计落在头圆边以内，视觉上"长在头上"
  ir.push({ op: "polygon", points: parts.ears.leftOuter, fill: C.fur });
  ir.push({ op: "polygon", points: parts.ears.leftInner, fill: C.innerEar });
  ir.push({ op: "polygon", points: parts.ears.leftOuter.map((p) => P(mx(p.x), p.y)), fill: C.fur });
  ir.push({ op: "polygon", points: parts.ears.leftInner.map((p) => P(mx(p.x), p.y)), fill: C.innerEar });

  // 额头 M 纹
  for (const s of parts.foreheadStripes) {
    ir.push(stroke([{ c: "M", x: s.x1, y: s.y1 }, { c: "L", x: s.x2, y: s.y2 }], C.furDark, 11));
  }

  // 口鼻区
  ir.push(shape(parts.muzzle.outline, C.cream));

  // 眼（琥珀 + 瞳 + 高光）
  for (const ex of parts.eyes.x) {
    ir.push({ op: "circle", cx: ex, cy: parts.eyes.y, r: parts.eyes.r, fill: C.eye });
    ir.push({ op: "circle", cx: ex, cy: parts.eyes.y + 2, r: parts.eyes.pupilR, fill: C.pupil });
    ir.push({ op: "circle", cx: ex - 6, cy: parts.eyes.y - 8, r: parts.eyes.hlR, fill: C.highlight });
  }

  // 腮红（半透明）
  for (const bx of parts.blush.x) {
    ir.push({ op: "circle", cx: bx, cy: parts.blush.y, r: parts.blush.r, fill: C.innerEar, opacity: parts.blush.opacity });
  }

  // 鼻 + 嘴
  ir.push({ op: "polygon", points: parts.nose, fill: C.nose });
  ir.push(stroke(parts.mouth.philtrum, C.line, parts.mouth.width));
  ir.push(stroke(parts.mouth.omega, C.line, parts.mouth.width));

  // 胡须（左右各 3）
  for (const w of parts.whiskers) {
    ir.push(stroke([{ c: "M", x: w.x1, y: w.y1 }, { c: "L", x: w.x2, y: w.y2 }], C.cream, 4));
    ir.push(stroke([{ c: "M", x: mx(w.x1), y: w.y1 }, { c: "L", x: mx(w.x2), y: w.y2 }], C.cream, 4));
  }

  return ir;
}

// ————— 渲染 + 门禁 —————
const ir = catIR();
validateIR(ir, RENDER);
writeFileSync(join(OUT, "demo-cat.svg"), renderSVG(ir, RENDER));

const svgPix = (() => {
  const raster = new Resvg(renderSVG(ir, RENDER), { fitTo: { mode: "width", value: SIZE } }).render();
  if (raster.pixels.length !== SIZE * SIZE * 4) throw new Error("resvg 像素尺寸不符");
  return raster.pixels;
})();

const canvasPix = (() => {
  const canvas = createCanvas(SIZE, SIZE);
  const ctx = canvas.getContext("2d");
  renderCanvas(ir, ctx, RENDER);
  return ctx.getImageData(0, 0, SIZE, SIZE).data;
})();

const SS = 2;
let webglPix = null;
try {
  const glCtx = await createGLContext(SIZE * SS, SIZE * SS);
  webglPix = downsample2x(renderWebGL(ir, glCtx, RENDER), SIZE, SIZE);
} catch (e) {
  console.warn(`[demo-cat] Node 端 WebGL 不可用（browser-only），跳过 WebGL 产物与 G4-WebGL：${e.message}`);
}

// 光栅产物
writeFileSync(join(OUT, "demo-cat.svg.png"), Buffer.from(new Resvg(renderSVG(ir, RENDER), { fitTo: { mode: "width", value: SIZE } }).render().asPng()));
{
  const canvas = createCanvas(SIZE, SIZE);
  renderCanvas(ir, canvas.getContext("2d"), RENDER);
  writeFileSync(join(OUT, "demo-cat.canvas.png"), canvas.toBuffer("image/png"));
}
if (webglPix) {
  writeFileSync(join(OUT, "demo-cat.webgl.png"), await (async () => {
    const { createCanvas: cc } = await import("@napi-rs/canvas");
    const c2 = cc(SIZE, SIZE);
    const ctx2 = c2.getContext("2d");
    const img = ctx2.createImageData(new Uint8ClampedArray(webglPix.buffer), SIZE, SIZE);
    ctx2.putImageData(img, 0, 0);
    return c2.toBuffer("image/png");
  })());
}

// G3 复现：再装配一次逐字节比对
const g3 = JSON.stringify(catIR()) === JSON.stringify(ir);

// G4 跨渲染
const blurC = (pix, r) => boxBlurRGBA(pix, SIZE, SIZE, r);
const g4svgCanvas = sampleCompare(blurC(svgPix, 2), blurC(canvasPix, 2), { width: SIZE, height: SIZE, stride: 4, maxDelta: 24 });
const g4svgWebgl = webglPix
  ? sampleCompare(blurC(svgPix, 4), blurC(webglPix, 4), { width: SIZE, height: SIZE, stride: 4, maxDelta: 24 })
  : null;

// G5 / G6
const g5 = checkContrast(ir);
const g6 = checkBounds(ir, RENDER);

const report = {
  what: "S1 示范猫：手写 IR 具象图形可行性验证",
  instructions: ir.length,
  g3_reproducible: g3,
  g4_svg_vs_canvas: { rate: Number(g4svgCanvas.rate.toFixed(6)), threshold: 0.01, ok: g4svgCanvas.rate < 0.01 },
  g4_svg_vs_webgl: g4svgWebgl
    ? { rate: Number(g4svgWebgl.rate.toFixed(6)), threshold: 0.02, ok: g4svgWebgl.rate < 0.02 }
    : { skipped: true, reason: "Node 端无 gl（browser-only）" },
  g5_contrast: { ok: g5.ok, minRatio: g5.minRatio, strongShare: g5.strongShare, worstColor: g5.worstColor },
  g6_bounds: { ok: g6.ok, violations: g6.violations?.length ?? 0 },
};
report.allPass = g3 && g4svgCanvas.rate < 0.01 && (g4svgWebgl ? g4svgWebgl.rate < 0.02 : true) && g5.ok && g6.ok;
writeFileSync(join(OUT, "demo-cat-report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (!report.allPass) process.exit(1);
