/**
 * 真实 flow-field 隔离实验：用真实 generate()，逐项改参数/改字段，定位分叉来源。
 * 用法：node tools/isolate-flowfield.mjs
 */
import { Resvg } from "@resvg/resvg-js";
import { createCanvas } from "@napi-rs/canvas";
import { buildPackage } from "../src/package.js";
import { generate } from "../src/algorithms/flow-field.js";
import { renderSVG } from "../src/renderers/svg.js";
import { renderCanvas } from "../src/renderers/canvas.js";
import { sampleCompare, boxBlurRGBA } from "../src/gates.js";

const spec = (over = {}) => ({
  algorithm: "flow-field",
  seed: 42,
  params: { curves: 800, steps: 48, stepLen: 3, palette: "dorian" },
  render: { target: svg => svg, ...{} },
  ...over,
});

async function main() {
  const { sampleCompare, boxBlurRGBA } = await import("../src/gates.js");
  const W = 800;

  function measure(label, ir, { blur = 2 } = {}) {
    const svg = renderSVG(ir, { width: W, height: W });
    const svgPix = new Resvg(svg, { fitTo: { mode: "width", value: W } }).render().pixels;
    const canvas = createCanvas(W, W);
    const ctx = canvas.getContext("2d");
    renderCanvas(ir, ctx, { width: W, height: W });
    const canvasPix = ctx.getImageData(0, 0, W, W).data;
    let a = svgPix, b = canvasPix;
    if (blur > 0) {
      a = boxBlurRGBA(a, W, W, blur);
      b = boxBlurRGBA(b, W, W, blur);
    }
    const cmp = sampleCompare(a, b, { width: W, height: W, stride: 4, maxDelta: 24 });
    console.log(`${label.padEnd(44)} blur${blur} 误差率=${(cmp.rate * 100).toFixed(3).padStart(8)}%  最大=${cmp.maxSeen.toFixed(1).padStart(7)}  不一致=${cmp.mismatched}/${cmp.samples}`);
  }

  const mkPack = (params) => buildPackage({ algorithm: "flow-field", seed: 42, params, render: { target: "svg", width: 800, height: 800 } });

  // 基线：真实参数
  measure("真实参数 (800曲线 透明0.45-0.85)", generate(mkPack({ curves: 800, steps: 48, stepLen: 3, palette: "dorian" }), { width: 800, height: 800 }));

  // 曲线数递减
  for (const curves of [400, 200, 100, 50]) {
    measure(`curves=${curves}`, generate(mkPack({ curves, steps: 48, stepLen: 3, palette: "dorian" }), { width: 800, height: 800 }));
  }

  // 全不透明（把 opacity 字段删掉）
  const irOpaque = generate(mkPack({ curves: 800, steps: 48, stepLen: 3, palette: "dorian" }), { width: 800, height: 800 })
    .map((i) => (i.op === "path" ? { ...i, opacity: undefined } : i));
  measure("真实几何 全不透明", irOpaque);

  // 单色（排除多色叠加）
  const irOneColor = generate(mkPack({ curves: 800, steps: 48, stepLen: 3, palette: "dorian" }), { width: 800, height: 800 })
    .map((i) => (i.op === "path" ? { ...i, stroke: "#5aa9e6" } : i));
  measure("真实几何 全单色", irOneColor);

  // 步数递减（短折线）
  for (const steps of [24, 12, 6]) {
    measure(`steps=${steps}（短折线）`, generate(mkPack({ curves: 800, steps, stepLen: 3, palette: "dorian" }), { width: 800, height: 800 }));
  }

  // blur 增大
  for (const r of [3, 4]) {
    measure(`真实参数 blur=${r}`, generate(mkPack({ curves: 800, steps: 48, stepLen: 3, palette: "dorian" }), { width: 800, height: 800 }), { blur: r });
  }
}

main();
