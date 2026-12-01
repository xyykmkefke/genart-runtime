/**
 * flow-field 跨渲染差异根因诊断：控制变量，找出 resvg 与 Canvas 在哪个环节分叉。
 * 用法：node tools/diagnose-flowfield.mjs
 */
import { Resvg } from "@resvg/resvg-js";
import { createCanvas } from "@napi-rs/canvas";
import { mulberry32, range } from "../src/prng.js";
import { renderSVG } from "../src/renderers/svg.js";
import { renderCanvas } from "../src/renderers/canvas.js";
import { sampleCompare, boxBlurRGBA } from "../src/gates.js";

const W = 400;
const H = 400;

function lineIR({ n, opacity, strokeWidth, segmentsPerLine = 1 }) {
  const ir = [
    {
      op: "polygon",
      points: [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }],
      fill: "#101418",
    },
  ];
  const rng = mulberry32(42);
  for (let i = 0; i < n; i++) {
    let x = range(rng, 0, W);
    let y = range(rng, 0, H);
    const segments = [{ c: "M", x, y }];
    for (let s = 0; s < segmentsPerLine; s++) {
      const a = range(rng, 0, Math.PI * 2);
      x += 3 * Math.cos(a);
      y += 3 * Math.sin(a);
      segments.push({ c: "L", x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 });
    }
    ir.push({
      op: "path",
      segments,
      stroke: "#5aa9e6",
      stroke_width: strokeWidth,
      ...(opacity < 1 ? { opacity } : {}),
      closed: false,
    });
  }
  return ir;
}

function rasterize(ir) {
  const svg = renderSVG(ir, { width: W, height: H });
  const svgPix = new Resvg(svg, { fitTo: { mode: "width", value: W } }).render().pixels;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  renderCanvas(ir, ctx, { width: W, height: H });
  const canvasPix = ctx.getImageData(0, 0, W, H).data;
  return { svgPix, canvasPix, svg };
}

function report(label, ir, { blur = 0 } = {}) {
  const { svgPix, canvasPix } = rasterize(ir);
  let a = svgPix;
  let b = canvasPix;
  if (blur > 0) {
    a = boxBlurRGBA(a, W, H, blur);
    b = boxBlurRGBA(b, W, H, blur);
  }
  const cmp = sampleCompare(a, b, { width: W, height: H, stride: 4, maxDelta: 24 });
  console.log(
    `${label.padEnd(46)} 误差率=${(cmp.rate * 100).toFixed(2).padStart(7)}%  最大距离=${cmp.maxSeen.toFixed(1).padStart(7)}  不一致点=${cmp.mismatched}/${cmp.samples}`
  );
}

console.log("== 根因诊断（400x400, stride=4） ==");
report("1 条线  宽2  无透明", lineIR({ n: 1, opacity: 1, strokeWidth: 2 }));
report("10 条线 宽2  无透明", lineIR({ n: 10, opacity: 1, strokeWidth: 2 }));
report("100 条线 宽2 无透明", lineIR({ n: 100, opacity: 1, strokeWidth: 2 }));
report("100 条线 宽2 透明0.6", lineIR({ n: 100, opacity: 0.6, strokeWidth: 2 }));
report("100 条线 宽5 无透明", lineIR({ n: 100, opacity: 1, strokeWidth: 5 }));
report("100 条线 宽1 无透明", lineIR({ n: 100, opacity: 1, strokeWidth: 1 }));
report("100 条线 宽2 无透明 blur2", lineIR({ n: 100, opacity: 1, strokeWidth: 2 }), { blur: 2 });
report("100 条线 宽5 无透明 blur2", lineIR({ n: 100, opacity: 1, strokeWidth: 5 }), { blur: 2 });
console.log("== 逼近真实 flow-field（折线 + 密集 + 半透明） ==");
report("100 条折线×48段 宽2 不透明", lineIR({ n: 100, opacity: 1, strokeWidth: 2, segmentsPerLine: 48 }));
report("800 条折线×48段 宽2 不透明", lineIR({ n: 800, opacity: 1, strokeWidth: 2, segmentsPerLine: 48 }));
report("800 条折线×48段 宽2 透明0.6", lineIR({ n: 800, opacity: 0.6, strokeWidth: 2, segmentsPerLine: 48 }));
report("800 条折线×48段 宽2 透明0.6 blur2", lineIR({ n: 800, opacity: 0.6, strokeWidth: 2, segmentsPerLine: 48 }), { blur: 2 });
report("800 条折线×48段 宽1.5 透明0.6 blur2", lineIR({ n: 800, opacity: 0.6, strokeWidth: 1.5, segmentsPerLine: 48 }), { blur: 2 });
report("800 条折线×48段 宽2.5 透明0.6 blur2", lineIR({ n: 800, opacity: 0.6, strokeWidth: 2.5, segmentsPerLine: 48 }), { blur: 2 });
console.log("== 密度 vs 折线性 分离 ==");
report("800 条单段线 宽2 不透明", lineIR({ n: 800, opacity: 1, strokeWidth: 2, segmentsPerLine: 1 }));
report("800 条单段线 宽2 透明0.6", lineIR({ n: 800, opacity: 0.6, strokeWidth: 2, segmentsPerLine: 1 }));
report("800 条单段线 宽2 透明0.6 blur2", lineIR({ n: 800, opacity: 0.6, strokeWidth: 2, segmentsPerLine: 1 }), { blur: 2 });
report("20 条折线×48段 宽2 不透明", lineIR({ n: 20, opacity: 1, strokeWidth: 2, segmentsPerLine: 48 }));
report("20 条折线×48段 宽2 不透明 blur2", lineIR({ n: 20, opacity: 1, strokeWidth: 2, segmentsPerLine: 48 }), { blur: 2 });
