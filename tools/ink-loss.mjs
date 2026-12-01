/**
 * skia 丢墨测量：单条曲线，段数递增，两渲染器墨量对比。
 * 用法：node tools/ink-loss.mjs
 */
import { Resvg } from "@resvg/resvg-js";
import { createCanvas } from "@napi-rs/canvas";
import { buildPackage } from "../src/package.js";
import { generate } from "../src/algorithms/flow-field.js";
import { renderSVG } from "../src/renderers/svg.js";
import { renderCanvas } from "../src/renderers/canvas.js";

const W = 800;
const pack = buildPackage({
  algorithm: "flow-field",
  seed: 42,
  params: { curves: 800, steps: 48, stepLen: 3, palette: "dorian" },
  render: { target: "svg", width: 800, height: 800 },
});
const ir = generate(pack, { width: W, height: W });
const bg = ir[0];

function inkOf(instructions) {
  const svg = renderSVG(instructions, { width: W, height: W });
  const svgPix = new Resvg(svg, { fitTo: { mode: "width", value: W } }).render().pixels;
  const c = createCanvas(W, W);
  const ctx = c.getContext("2d");
  renderCanvas(instructions, ctx, { width: W, height: W });
  const cpix = ctx.getImageData(0, 0, W, W).data;
  const isBg = (pix, j) => Math.abs(pix[j] - 0x10) < 3 && Math.abs(pix[j + 1] - 0x14) < 3 && Math.abs(pix[j + 2] - 0x18) < 3;
  let inkSvg = 0;
  let inkCanvas = 0;
  for (let i = 0; i < W * W; i++) {
    const j = i * 4;
    if (!isBg(svgPix, j)) inkSvg++;
    if (!isBg(cpix, j)) inkCanvas++;
  }
  return { inkSvg, inkCanvas };
}

console.log("== 单条曲线，段数递增（round/round, width≈1.73） ==");
console.log("段数  SVG墨量  Canvas墨量  比率(S/C)");
for (const take of [2, 4, 8, 12, 16, 24, 32, 48]) {
  const segs = ir[1].segments.slice(0, take + 1);
  const { inkSvg, inkCanvas } = inkOf([bg, { ...ir[1], segments: segs }]);
  console.log(`${String(take).padStart(3)}  ${String(inkSvg).padStart(7)}  ${String(inkCanvas).padStart(9)}  ${(inkSvg / inkCanvas).toFixed(3)}`);
}

console.log("\n== 对照：直线段（同宽度） ==");
for (const width of [1.0, 1.7327, 3]) {
  const line = {
    op: "path",
    segments: [{ c: "M", x: 100, y: 400 }, { c: "L", x: 700, y: 400 }],
    stroke: "#cdce9f",
    stroke_width: width,
    linecap: "round",
    linejoin: "round",
    closed: false,
  };
  const { inkSvg, inkCanvas } = inkOf([bg, line]);
  console.log(`width=${String(width).padStart(6)}  SVG=${String(inkSvg).padStart(7)}  Canvas=${String(inkCanvas).padStart(7)}  比率=${(inkSvg / inkCanvas).toFixed(3)}`);
}

console.log("\n== 对照：锯齿折线（大角度拐弯，非平滑） ==");
const zigzag = {
  op: "path",
  segments: [
    { c: "M", x: 100, y: 400 },
    { c: "L", x: 160, y: 340 }, { c: "L", x: 220, y: 400 }, { c: "L", x: 280, y: 340 },
    { c: "L", x: 340, y: 400 }, { c: "L", x: 400, y: 340 }, { c: "L", x: 460, y: 400 },
  ],
  stroke: "#cdce9f",
  stroke_width: 2,
  linecap: "round",
  linejoin: "round",
  closed: false,
};
{
  const { inkSvg, inkCanvas } = inkOf([bg, zigzag]);
  console.log(`锯齿折线  SVG=${inkSvg}  Canvas=${inkCanvas}  比率=${(inkSvg / inkCanvas).toFixed(3)}`);
}
