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

test("validateIR 输入校验：坏 points/segments/render 报明确错误而非 TypeError", () => {
  // 回归：points 含 null → TypeError reading 'x'；segments 含 null → reading 'c'；
  // 缺 render → destructure TypeError；render 尺寸 0 则静默放行。
  const R = { width: 10, height: 10 };
  assert.throws(() => validateIR([{ op: "polygon", points: [null, { x: 1, y: 1 }, { x: 2, y: 2 }], fill: "#101010" }], R), /第 0 个点必须是/);
  assert.throws(() => validateIR([{ op: "polygon", points: [{ x: 1, y: 1 }, 42, { x: 2, y: 2 }], fill: "#101010" }], R), /第 1 个点必须是/);
  assert.throws(() => validateIR([{ op: "path", segments: [null, { c: "L", x: 1, y: 1 }], stroke: "#101010", stroke_width: 1 }], R), /第 0 个 segment/);
  assert.throws(() => validateIR([{ op: "circle", cx: 5, cy: 5, r: 1, fill: "#101010" }], undefined), /width\/height/);
  assert.throws(() => validateIR([{ op: "circle", cx: 5, cy: 5, r: 1, fill: "#101010" }], { width: 0, height: 10 }), /width\/height/);
  assert.doesNotThrow(() => validateIR([{ op: "circle", cx: 5, cy: 5, r: 1, fill: "#101010" }], R));
});

test("stroke 校验：stroke 必须带 stroke_width，linecap/linejoin 枚举受限", () => {
  assert.throws(() => validateIR([{ op: "path", segments: [{ c: "M", x: 0, y: 0 }, { c: "L", x: 1, y: 1 }], stroke: "#101418" }], { width: 10, height: 10 }));
  assert.throws(() => validateIR([{ op: "path", segments: [{ c: "M", x: 0, y: 0 }, { c: "L", x: 1, y: 1 }], stroke: "#101418", stroke_width: 2, linecap: "wavy" }], { width: 10, height: 10 }));
  assert.throws(() => validateIR([{ op: "path", segments: [{ c: "M", x: 0, y: 0 }, { c: "L", x: 1, y: 1 }], stroke: "#101418", stroke_width: 2, linejoin: "spike" }], { width: 10, height: 10 }));
  assert.doesNotThrow(() => validateIR([{ op: "path", segments: [{ c: "M", x: 0, y: 0 }, { c: "L", x: 1, y: 1 }], stroke: "#101418", stroke_width: 2, linecap: "round", linejoin: "round" }], { width: 10, height: 10 }));
});

test("渲染器输入校验：缺省/非法 render 与 ctx 报字段错误而非 TypeError", () => {
  // 回归：renderSVG/renderCanvas 缺 render 抛 destructure TypeError，尺寸 0 直接产出
  // width="0" / 空画布；ctx 缺失则撞 ctx.clearRect。
  const ir = [{ op: "circle", cx: 5, cy: 5, r: 2, fill: "#101010" }];
  assert.throws(() => renderSVG(ir, undefined), /renderSVG/);
  assert.throws(() => renderSVG(ir, { width: 0, height: 10 }), /renderSVG/);
  assert.throws(() => renderCanvas(ir, { clearRect() {} }, undefined), /renderCanvas/);
  assert.throws(() => renderCanvas(ir, undefined, { width: 10, height: 10 }), /renderCanvas.*ctx/);
  // 容器/元素入参：null、undefined、对象、数组里的 null 都必须报字段错误而非裸 TypeError。
  const ctx = { clearRect() {}, save() {}, restore() {}, beginPath() {}, arc() {}, closePath() {}, fill() {}, stroke() {}, moveTo() {} };
  for (const bad of [null, undefined, {}, "x"]) {
    assert.throws(() => renderSVG(bad, { width: 10, height: 10 }), /renderSVG.*ir 必须是指令数组/);
    assert.throws(() => renderCanvas(bad, { ...ctx }, { width: 10, height: 10 }), /renderCanvas.*ir 必须是指令数组/);
  }
  assert.throws(() => renderSVG([null], { width: 10, height: 10 }), /renderSVG.*指令必须是对象/);
  assert.throws(() => renderCanvas([null], { ...ctx }, { width: 10, height: 10 }), /renderCanvas.*指令必须是对象/);
  // options 传 null 也必须报字段错误（默认参数 = {} 对 null 不生效）。
  assert.throws(() => renderSVG(ir, null), /renderSVG.*render 必须是/);
  assert.throws(() => renderCanvas(ir, { ...ctx }, null), /renderCanvas.*render 必须是/);
  assert.throws(() => validateIR(ir, null), /validateIR.*render 必须是/);
  assert.match(renderSVG(ir, { width: 10, height: 10 }), /width="10"/);
});

test("回归：stroke-only path 的 SVG 必须带 fill=none（resvg 黑色默认填充陷阱）", () => {
  const p = pack();
  const ir = generate(p, p.render).map((i) => ({ ...i, stroke: "#5aa9e6", stroke_width: 2, fill: undefined, linecap: "round", linejoin: "round" }));
  validateIR(ir, p.render);
  const svg = renderSVG(ir, p.render);
  assert.ok(svg.includes('fill="none"'), "stroke-only 指令必须显式 fill=none");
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

// —— stroke-only 画风的跨渲染回归（AA 不敏感指标：blur=2 后比对） ——
import { boxBlurRGBA } from "../src/gates.js";
import { getAlgorithm } from "../src/algorithms/index.js";

function crossRenderCheck(algoId, params, seed) {
  const p = buildPackage({ algorithm: algoId, seed, params, render: { target: "svg", width: 400, height: 400 } });
  const ir = getAlgorithm(algoId).generate(p, p.render);
  validateIR(ir, p.render);
  const { width, height } = p.render;
  const svg = renderSVG(ir, p.render);
  const svgPix = new Resvg(svg, { fitTo: { mode: "width", value: width } }).render().pixels;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  renderCanvas(ir, ctx, p.render);
  const canvasPix = ctx.getImageData(0, 0, width, height).data;
  return sampleCompare(
    boxBlurRGBA(svgPix, width, height, 2),
    boxBlurRGBA(canvasPix, width, height, 2),
    { width, height, stride: 4, maxDelta: 24 }
  );
}

test("G4 跨渲染回归：flow-field（stroke-only 最坏情况）误差 < 1%", () => {
  const cmp = crossRenderCheck("flow-field", { curves: 400, steps: 48, stepLen: 3, palette: "dorian" }, 42);
  assert.ok(cmp.rate < 0.01, `误差率 ${(cmp.rate * 100).toFixed(3)}% 超过 1%`);
});

test("G4 跨渲染回归：packed-circles 误差 < 1%", () => {
  const cmp = crossRenderCheck("packed-circles", { minR: 3, maxR: 20, attempts: 1500, palette: "nocturne" }, 42);
  assert.ok(cmp.rate < 0.01, `误差率 ${(cmp.rate * 100).toFixed(3)}% 超过 1%`);
});

// —— 原始 IR 的跨渲染回归（不经过算法，专打 spec 允许但算法未使用的组合） ——
function crossRenderIR(ir, width, height) {
  validateIR(ir, { width, height });
  const svg = renderSVG(ir, { width, height });
  const svgPix = new Resvg(svg, { fitTo: { mode: "width", value: width } }).render().pixels;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  renderCanvas(ir, ctx, { width, height });
  const canvasPix = ctx.getImageData(0, 0, width, height).data;
  return sampleCompare(
    boxBlurRGBA(svgPix, width, height, 2),
    boxBlurRGBA(canvasPix, width, height, 2),
    { width, height, stride: 4, maxDelta: 24 }
  );
}

test("G4 回归：fill+stroke+opacity 按元素级组不透明度合成（Canvas 不得对两遍涂色各加一次 alpha）", () => {
  // 回归：Canvas 旧实现 fill、stroke 各按 globalAlpha 涂一遍，重叠区被混合两次；
  // 实测该组合 SVG vs Canvas 差异 9.32%（阈值 1%）。现在改为离屏合成后再整体透明。
  const W = 200, H = 200;
  const ir = [
    { op: "polygon", points: [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }], fill: "#101418" },
    { op: "circle", cx: 100, cy: 100, r: 60, fill: "#ff4d6d", stroke: "#4dd0ff", stroke_width: 20, opacity: 0.5 },
    { op: "circle", cx: 140, cy: 90, r: 40, fill: "#ff4d6d", stroke: "#ff4d6d", stroke_width: 16, opacity: 0.5 },
  ];
  const cmp = crossRenderIR(ir, W, H);
  assert.ok(cmp.rate < 0.01, `误差率 ${(cmp.rate * 100).toFixed(3)}% 超过 1%`);
});

test("G4 回归：尖锐 miter 折返按 miterlimit=4 对齐 SVG（Canvas 默认 10）", () => {
  // 回归：SVG 的 miterlimit 默认 4、Canvas 默认 10；8 点自交 polygon 的尖锐折返
  // 在旧实现下差异 3.76%（max 通道差 348.7），显式 miterLimit=4 后归零。
  const W = 200, H = 200;
  const ir = [
    { op: "polygon", points: [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }], fill: "#101418" },
    {
      op: "polygon",
      points: [
        { x: 61.47535680793226, y: 32.715272111818194 },
        { x: 187.56295978091657, y: 95.31163210049272 },
        { x: 136.4112454932183, y: 172.50791429542005 },
        { x: 74.49498442001641, y: 26.64968380704522 },
        { x: 179.53383824788034, y: 165.45758270658553 },
        { x: 62.38882876932621, y: 148.8003100734204 },
        { x: 23.373805359005928, y: 163.21955481544137 },
        { x: 196.00845449604094, y: 29.402437759563327 },
      ],
      stroke: "#ffc2d1",
      stroke_width: 16.83671635063365,
      linecap: "square",
      linejoin: "miter",
    },
  ];
  const cmp = crossRenderIR(ir, W, H);
  assert.ok(cmp.rate < 0.01, `误差率 ${(cmp.rate * 100).toFixed(3)}% 超过 1%`);
});
