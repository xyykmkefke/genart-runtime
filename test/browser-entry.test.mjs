/**
 * 浏览器入口的纯函数测试（不触碰 DOM）：重摇种子必须只换 seed。
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { buildPackage } from "../src/package.js";
import { rerollPack, exportFileBase, renderSafely, initGallery } from "../src/browser-entry.js";

test("rerollPack 保留 render.target：重摇不静默改写 canvas/webgl 包声明", () => {
  // 回归：旧实现把 target 硬写成 "svg"，canvas/webgl 包重摇后导出的 .art.json
  // 声明与实际不符，且指纹按被改写的 target 计算。
  for (const target of ["svg", "canvas", "webgl"]) {
    const pack = buildPackage({
      algorithm: "radial-petals",
      seed: 1,
      params: {},
      render: { target, width: 320, height: 240 },
    });
    const next = rerollPack(pack, 2);
    assert.equal(next.render.target, target, `target 被改写: ${next.render.target}`);
    assert.equal(next.render.width, 320);
    assert.equal(next.render.height, 240);
    assert.equal(next.seed, 2);
    assert.notEqual(next.fingerprint, pack.fingerprint);
  }
});

test("rerollPack 保留参数与动画声明，同 seed 重摇逐字节一致", () => {
  const pack = buildPackage({
    algorithm: "orbit-petals",
    seed: 42,
    params: { petals: 12, layers: 3, breatheAmp: 0.1 },
    render: { target: "canvas", width: 400, height: 400 },
    animation: { fps: 24, frames: 72 },
  });
  const same = rerollPack(pack, 42);
  assert.deepEqual(same, pack);
  const next = rerollPack(pack, 43);
  assert.deepEqual(next.params, pack.params);
  assert.deepEqual(next.animation, pack.animation);
  assert.equal(next.algorithm.id, pack.algorithm.id);
});

test("exportFileBase：同算法同 seed 不同参数不再同名（导出文件名碰撞回归）", () => {
  // 回归：id = 算法 + seed，不含参数；curated 里 skeleton-flat seed 42 有 9 件同 id
  // 作品，导出 JSON/SVG/PNG 会互相覆盖。文件名必须再带指纹短哈希。
  const mk = (symmetry) =>
    buildPackage({
      algorithm: "radial-petals",
      seed: 42,
      params: { symmetry },
      render: { target: "svg", width: 100, height: 100 },
    });
  const a = mk(8);
  const b = mk(12);
  assert.equal(a.id, b.id, "构造前提：id 不含参数");
  assert.notEqual(a.fingerprint, b.fingerprint);
  const fa = exportFileBase(a);
  const fb = exportFileBase(b);
  assert.notEqual(fa, fb, "同 id 不同指纹必须得到不同文件名");
  assert.match(fa, /^urn-art-radialpetals-42-[0-9a-f]{8}$/);
  // 无指纹时退回 id（并对冒号做替换）
  assert.equal(exportFileBase({ id: "x:y" }), "x-y");
});

test("renderSafely：渲染抛错被捕获并记录，不向上抛", () => {
  const seen = [];
  const ok = renderSafely(() => 42, "ok", () => {});
  assert.deepEqual(ok, { ok: true, value: 42 });
  const bad = renderSafely(() => {
    throw new Error("boom");
  }, "坏包", (msg, err) => seen.push([msg, err.message]));
  assert.equal(bad.ok, false);
  assert.equal(bad.error.message, "boom");
  assert.equal(seen.length, 1);
  assert.match(seen[0][0], /坏包 渲染失败/);
});

test("initGallery 单包渲染失败不拖垮整页（DOM 桩）", () => {
  // 回归：drawCard 直接 renderToCanvas，坏包会让 initGallery 整体抛出、47 张卡片全空。
  const ctx = {
    save() {}, restore() {}, scale() {}, clearRect() {}, beginPath() {}, closePath() {},
    arc() {}, fill() {}, stroke() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {},
    set globalAlpha(v) {}, set fillStyle(v) {}, set strokeStyle(v) {}, set lineWidth(v) {},
    set lineCap(v) {}, set lineJoin(v) {},
  };
  const makeEl = (tag) => {
    const node = {
      tagName: tag, children: [], listeners: {}, className: "", textContent: "", innerHTML: "",
      width: 0, height: 0, style: {}, dataset: {},
      appendChild(c) { this.children.push(c); return c; },
      addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); },
      setAttribute() {}, remove() {},
    };
    if (tag === "canvas") node.getContext = () => ctx;
    return node;
  };
  const prevDoc = globalThis.document;
  const prevError = console.error;
  const errors = [];
  globalThis.document = { createElement: makeEl };
  console.error = (...a) => errors.push(a);
  try {
    const good = buildPackage({ algorithm: "radial-petals", seed: 1, params: {}, render: { target: "svg", width: 20, height: 20 } });
    const bad = { id: "bad-pack", algorithm: { id: "not-registered" }, params: {}, render: { width: 20, height: 20 }, fingerprint: "sha256:dead" };
    const root = makeEl("div");
    const { cards } = initGallery(root, [good, bad]);
    assert.equal(cards.length, 2, "坏包不能阻止其余卡片创建");
    assert.ok(root.children.length > 0, "网格应已挂到根节点");
    assert.equal(errors.length, 1, "坏包应记录一次渲染错误");
    assert.match(String(errors[0][0]), /bad-pack|渲染失败/);
  } finally {
    console.error = prevError;
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});
