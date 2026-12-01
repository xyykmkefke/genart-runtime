/**
 * 单折线二分定位：n=1 的折线在两渲染器间是否分叉？分叉在哪些 segment？
 * 用法：node tools/bisect-polyline.mjs
 */
import { Resvg } from "@resvg/resvg-js";
import { createCanvas } from "@napi-rs/canvas";
import { mulberry32, range } from "../src/prng.js";
import { renderSVG } from "../src/renderers/svg.js";
import { renderCanvas } from "../src/renderers/canvas.js";

const W = 400;
const H = 400;

function buildPath(rng, segmentsPerLine) {
  let x = range(rng, 0, W);
  let y = range(rng, 0, H);
  const segments = [{ c: "M", x, y }];
  for (let s = 0; s < segmentsPerLine; s++) {
    const a = range(rng, 0, Math.PI * 2);
    x += 3 * Math.cos(a);
    y += 3 * Math.sin(a);
    segments.push({ c: "L", x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 });
  }
  return segments;
}

function rasterize(ir) {
  const svg = renderSVG(ir, { width: W, height: H });
  const svgPix = new Resvg(svg, { fitTo: { mode: "width", value: W } }).render().pixels;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  renderCanvas(ir, ctx, { width: W, height: H });
  return { svgPix, canvasPix: ctx.getImageData(0, 0, W, H).data };
}

function diffStats(ir) {
  const { svgPix, canvasPix } = rasterize(ir);
  let maxD = 0;
  const hot = [];
  for (let i = 0; i < W * H; i++) {
    const j = i * 4;
    const dr = svgPix[j] - canvasPix[j];
    const dg = svgPix[j + 1] - canvasPix[j + 1];
    const db = svgPix[j + 2] - canvasPix[j + 2];
    const d = Math.sqrt(dr * dr + dg * dg + db * db);
    if (d > maxD) maxD = d;
    if (d > 24) hot.push({ x: i % W, y: Math.floor(i / W), d: Math.round(d) });
  }
  return { maxD, hot };
}

// —— 实验 1：单条折线，段数递增 ——
console.log("== 单折线，段数递增（宽2 不透明） ==");
for (const [join, cap] of [["miter", "butt"], ["round", "round"]]) {
for (const nSeg of [4, 8, 16, 24, 48]) {
  const rng = mulberry32(42);
  const segments = buildPath(rng, nSeg);
  const { maxD, hot } = diffStats([
    {
      op: "polygon",
      points: [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }],
      fill: "#101418",
    },
    { op: "path", segments, stroke: "#5aa9e6", stroke_width: 2, linejoin: join, linecap: cap, closed: false },
  ]);
  console.log(`段数=${String(nSeg).padStart(3)}  最大距离=${maxD.toFixed(1).padStart(7)}  不一致像素=${hot.length}`);
  if (nSeg === 48 && hot.length > 0) {
    console.log(`  join=${join} cap=${cap}`);
    console.log("  折线坐标（前 12 个）:", segments.slice(0, 12).map((s) => `(${s.x},${s.y})`).join(" "));
    console.log("  热点（前 10）:", hot.slice(0, 10).map((h) => `(${h.x},${h.y},d=${h.d})`).join(" "));
    console.log("  折线坐标范围: x∈[" + Math.min(...segments.map((s) => s.x)).toFixed(1) + "," + Math.max(...segments.map((s) => s.x)).toFixed(1) + "] y∈[" + Math.min(...segments.map((s) => s.y)).toFixed(1) + "," + Math.max(...segments.map((s) => s.y)).toFixed(1) + "]");
  }
}

// —— 实验 2：段数=48 时逐段二分，找出从哪个段开始分叉 ——
console.log("\n== 段数 48 逐段二分（round/round） ==");
const rng = mulberry32(42);
const full = buildPath(rng, 48);
const bg = {
  op: "polygon",
  points: [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }],
  fill: "#101418",
};
for (const take of [6, 12, 24, 36, 42, 46, 48]) {
  const { maxD, hot } = diffStats([bg, { op: "path", segments: full.slice(0, take + 1), stroke: "#5aa9e6", stroke_width: 2, linejoin: "round", linecap: "round", closed: false }]);
  console.log(`前 ${String(take).padStart(3)} 段  最大距离=${maxD.toFixed(1).padStart(7)}  不一致像素=${hot.length}`);
}
}
