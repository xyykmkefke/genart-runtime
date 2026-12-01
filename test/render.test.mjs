import { test } from "node:test";
import assert from "node:assert/strict";
import { createCanvas } from "@napi-rs/canvas";
import { Resvg } from "@resvg/resvg-js";

import { buildPackage } from "../src/package.js";
import { generate } from "../src/algorithms/radial-petals.js";
import { validateIR } from "../src/ir.js";
import { renderSVG } from "../src/renderers/svg.js";
import { renderCanvas } from "../src/renderers/canvas.js";
import { sampleCompare } from "../src/gates.js";

function pack() {
  return buildPackage({ seed: 42, params: { symmetry: 8, layers: 5, palette: "dorian" }, render: { target: "svg", width: 400, height: 400 } });
}

test("validateIR 拒绝非法颜色（#rgba、命名色、缺 fill）", () => {
  assert.throws(() => validateIR([{ op: "circle", cx: 1, cy: 1, r: 1, fill: "red" }], { width: 10, height: 10 }));
  assert.throws(() => validateIR([{ op: "circle", cx: 1, cy: 1, r: 1, fill: "#fff" }], { width: 10, height: 10 }));
  assert.throws(() => validateIR([{ op: "circle", cx: 1, cy: 1, r: 1 }], { width: 10, height: 10 }));
  assert.throws(() => validateIR([{ op: "rect", x: 0 }], { width: 10, height: 10 }));
});

test("SVG 渲染器输出合法结构", () => {
  const p = pack();
  const svg = renderSVG(generate(p, p.render), p.render);
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(svg.includes("<polygon"));
  assert.ok(svg.includes("<path"));
  assert.ok(svg.includes("<circle"));
  assert.ok(!svg.includes("NaN"));
  assert.ok(!svg.includes("undefined"));
});

test("G4 跨渲染一致：SVG 光栅 vs Canvas 光栅 采样误差 < 1%", () => {
  const p = pack();
  const ir = generate(p, p.render);
  validateIR(ir, p.render);
  const { width, height } = p.render;

  const svg = renderSVG(ir, p.render);
  const raster = new Resvg(svg, { fitTo: { mode: "width", value: width } }).render();
  const svgPix = raster.pixels;

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  renderCanvas(ir, ctx, p.render);
  const canvasPix = ctx.getImageData(0, 0, width, height).data;

  const cmp = sampleCompare(svgPix, canvasPix, { width, height, stride: 4, maxDelta: 24 });
  assert.ok(cmp.samples >= 10000, `采样点过少: ${cmp.samples}`);
  assert.ok(cmp.rate < 0.01, `误差率 ${(cmp.rate * 100).toFixed(3)}% 超过 1%`);
});
