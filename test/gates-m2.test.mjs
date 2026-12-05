/**
 * M2 门禁测试：G5 配色对比度 / G6 不越界 / G7 版本兼容。
 * 每个门禁都带负例——故意构造的坏作品必须被筛掉（M2 验收标准）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkContrast, checkBounds, checkVersionCompat, contrastRatio, relativeLuminance, boxBlurRGBA, sampleCompare } from "../src/gates.js";
import { buildPackage, fingerprintOf } from "../src/package.js";
import { getAlgorithm } from "../src/algorithms/index.js";

const BG = { op: "polygon", points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], fill: "#101418" };

test("WCAG 对比度基准值", () => {
  assert.equal(contrastRatio("#000000", "#ffffff").toFixed(2), "21.00");
  assert.ok(Math.abs(contrastRatio("#101418", "#101418") - 1) < 1e-9);
  // 黑比白亮值换算 sanity
  assert.ok(relativeLuminance("#ffffff") > relativeLuminance("#000000"));
});

test("G5 正例：三算法好作品的 IR 必须全过", () => {
  for (const [algo, params] of [
    ["radial-petals", {}],
    ["flow-field", { curves: 300 }],
    ["packed-circles", { attempts: 800 }],
  ]) {
    const pack = buildPackage({ algorithm: algo, seed: 42, params, render: { target: "svg", width: 400, height: 400 } });
    const ir = getAlgorithm(algo).generate(pack, pack.render);
    const g5 = checkContrast(ir);
    assert.ok(g5.ok, `${algo} 好作品不应被 G5 拒绝: ${JSON.stringify({ minRatio: g5.minRatio, strongShare: g5.strongShare })}`);
  }
});

test("G5 负例：隐身画（前景=背景）必须被筛掉", () => {
  const g5 = checkContrast([BG, { op: "circle", cx: 50, cy: 50, r: 20, fill: "#101418" }]);
  assert.equal(g5.ok, false);
  assert.equal(g5.floorOk, false, "对比度 1.0 必须低于地板 1.2");
});

test("G5 负例：整体低对比（全部元素 1.5 左右）覆盖率不足被筛掉", () => {
  const g5 = checkContrast([
    BG,
    ...Array.from({ length: 20 }, (_, i) => ({ op: "circle", cx: 10 + i * 4, cy: 50, r: 2, fill: "#2a3038" })),
  ]);
  assert.equal(g5.ok, false);
  assert.equal(g5.coverageOk, false);
});

test("G5 混合语义：低 opacity 的前景按与背景混合后的有效色计算", () => {
  // 白色 10% opacity 叠深背景 ≈ 背景色 → 地板应抓住
  const g5 = checkContrast([BG, { op: "circle", cx: 50, cy: 50, r: 20, fill: "#ffffff", opacity: 0.05 }]);
  assert.equal(g5.ok, false);
});

test("G5 混合上色：fill+stroke 并存时描边也要过对比度地板", () => {
  // 回归：IR 允许 fill 与 stroke 同时存在（§6.2「至少其一」），三个渲染器都会画描边。
  // 旧实现用 inst.fill ?? inst.stroke 只查 fill，"可见填充 + 背景色描边" 会隐身通过 G5。
  const g5 = checkContrast([BG, { op: "circle", cx: 50, cy: 50, r: 20, fill: "#5aa9e6", stroke: "#101418", stroke_width: 2 }]);
  assert.equal(g5.ok, false, "描边=背景色必须被地板抓住");
  assert.equal(g5.floorOk, false);
  assert.equal(g5.total, 2, "fill 与 stroke 应各计一次");
  assert.equal(g5.minRatio, 1);
  assert.equal(g5.worstColor, "#101418");
});

test("G6 正例：三算法好作品的 IR 必须全过", () => {
  for (const [algo, params] of [
    ["radial-petals", { symmetry: 16, layers: 2 }],
    ["flow-field", { curves: 400 }],
    ["packed-circles", { attempts: 800 }],
  ]) {
    const pack = buildPackage({ algorithm: algo, seed: 9999, params, render: { target: "svg", width: 400, height: 400 } });
    const ir = getAlgorithm(algo).generate(pack, pack.render);
    const g6 = checkBounds(ir, { width: 400, height: 400 });
    assert.ok(g6.ok, `${algo} 好作品不应越界: ${JSON.stringify(g6.violations)}`);
  }
});

test("G6 负例：出界圆与出界路径必须被筛掉", () => {
  const g6a = checkBounds([BG, { op: "circle", cx: 95, cy: 50, r: 20, fill: "#5aa9e6" }], { width: 100, height: 100 });
  assert.equal(g6a.ok, false);
  const g6b = checkBounds([BG, { op: "path", segments: [{ c: "M", x: -10, y: 50 }, { c: "L", x: 50, y: 50 }], stroke: "#5aa9e6", stroke_width: 2 }], { width: 100, height: 100 });
  assert.equal(g6b.ok, false);
});

test("G6 负例：Q 曲线弧身出界（控制点在画布外）必须被筛掉", () => {
  // 回归：旧实现只查段端点，M(10,50) Q(500,50)(90,50) 的端点在界内但弧身 x≈275 出界。
  const qBad = checkBounds(
    [BG, { op: "path", segments: [{ c: "M", x: 10, y: 50 }, { c: "Q", cx: 500, cy: 50, x: 90, y: 50 }], stroke: "#5aa9e6", stroke_width: 2 }],
    { width: 100, height: 100 }
  );
  assert.equal(qBad.ok, false);
  // 控制点在界内的平缓曲线仍然通过（不误报）
  const qOk = checkBounds(
    [BG, { op: "path", segments: [{ c: "M", x: 10, y: 50 }, { c: "Q", cx: 50, cy: 20, x: 90, y: 50 }], stroke: "#5aa9e6", stroke_width: 2 }],
    { width: 100, height: 100 }
  );
  assert.equal(qOk.ok, true);
});

test("G6 负例：square 线帽角点外延 √2·半宽必须计入", () => {
  const base = { op: "path", segments: [{ c: "M", x: 5, y: 50 }, { c: "L", x: 95, y: 50 }], stroke: "#5aa9e6", stroke_width: 10 };
  // butt 帽端点在半宽边界上，恰好通过
  assert.equal(checkBounds([BG, { ...base, linecap: "butt" }], { width: 100, height: 100 }).ok, true);
  // square 帽角点距端点 √2·5≈7.07，x=5 处超出
  assert.equal(checkBounds([BG, { ...base, linecap: "square" }], { width: 100, height: 100 }).ok, false);
});

test("G6 描边半宽计入：贴边细线不误报、粗线出界被抓", () => {
  // 1px 线在 x=99.5 处：半宽 0.5 + AA 容差 0.5 = 100.0 恰好不报
  const g6ok = checkBounds([BG, { op: "path", segments: [{ c: "M", x: 0, y: 50 }, { c: "L", x: 99.5, y: 50 }], stroke: "#5aa9e6", stroke_width: 1 }], { width: 100, height: 100 });
  assert.equal(g6ok.ok, true);
  // 6px 线在同位置：半宽 3 → 103 超界必报
  const g6bad = checkBounds([BG, { op: "path", segments: [{ c: "M", x: 0, y: 50 }, { c: "L", x: 99.5, y: 50 }], stroke: "#5aa9e6", stroke_width: 6 }], { width: 100, height: 100 });
  assert.equal(g6bad.ok, false);
});

test("G7 正例：运行时同版本包兼容", () => {
  const pack = buildPackage({ algorithm: "flow-field", seed: 1, params: {}, render: { target: "svg", width: 100, height: 100 } });
  const runtimeVersion = getAlgorithm("flow-field").ALGORITHM.version;
  assert.equal(checkVersionCompat(pack, runtimeVersion).ok, true);
});

test("G7 负例：超前主版本 / 坏版本号必须被筛掉", () => {
  const pack = buildPackage({ algorithm: "radial-petals", seed: 1, params: {}, render: { target: "svg", width: 100, height: 100 } });
  const future = { ...pack, algorithm: { ...pack.algorithm, version: "2.0.0" } };
  future.fingerprint = fingerprintOf(future); // G2 合法，专测 G7 语义
  assert.equal(checkVersionCompat(future, "1.0.0").ok, false);
  const junk = { ...pack, algorithm: { ...pack.algorithm, version: "not-semver" } };
  assert.equal(checkVersionCompat(junk, "1.0.0").ok, false);
});

test("门禁原语输入校验：坏 render/短缓冲/stride 0 必须抛错而不是静默通过或挂起", () => {
  // 回归：checkBounds(ir,{}) 旧实现 ok:true（G6 假阴性）；boxBlurRGBA 短缓冲越界读成 0；
  // sampleCompare stride=0 原地死循环（实测 timeout 3s 被杀）。
  const bg = { op: "polygon", points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], fill: "#101418" };
  const outside = { op: "circle", cx: 150, cy: 50, r: 10, fill: "#5aa9e6" };
  assert.throws(() => checkBounds([bg, outside], {}), /width\/height/);
  assert.throws(() => checkBounds([bg], { width: 0, height: 100 }), /width\/height/);
  assert.throws(() => checkBounds([bg], { width: 100, height: 100, aaTolerance: -1 }), /aaTolerance/);
  assert.throws(() => boxBlurRGBA(new Uint8Array(12), 4, 4, 1), /像素缓冲长度/);
  assert.throws(() => sampleCompare(new Uint8Array(16), new Uint8Array(16), { width: 2, height: 2, stride: 0 }), /stride/);
  assert.throws(() => sampleCompare(new Uint8Array(16), new Uint8Array(16), { width: 2, height: 2, stride: -2 }), /stride/);
  // 容器入参：null/undefined IR 或 null options/缓冲必须报字段错误而非裸 TypeError。
  for (const bad of [null, undefined]) {
    assert.throws(() => checkContrast(bad), /checkContrast.*ir 必须是指令数组/);
    assert.throws(() => checkBounds(bad, { width: 100, height: 100 }), /checkBounds.*ir 必须是指令数组/);
    assert.throws(() => sampleCompare(bad, new Uint8Array(16), { width: 2, height: 2 }), /sampleCompare.*像素缓冲/);
    assert.throws(() => sampleCompare(new Uint8Array(16), bad, { width: 2, height: 2 }), /sampleCompare.*像素缓冲/);
  }
  assert.throws(() => checkBounds([bg], null), /checkBounds.*render 必须是/);
  assert.throws(() => checkContrast([bg], null), /checkContrast.*options 必须是对象/);
  assert.throws(() => sampleCompare(new Uint8Array(16), new Uint8Array(16), null), /sampleCompare.*options 必须是对象/);
  // 省略 options 仍走默认值（undefined 不等同 null）。
  assert.doesNotThrow(() => checkContrast([bg], undefined));
  assert.throws(() => checkBounds([bg], undefined), /width\/height/);
  assert.throws(() => sampleCompare(new Uint8Array(16), new Uint8Array(16), undefined), /width\/height/);
  // 合法入参仍然工作
  assert.equal(checkBounds([bg], { width: 100, height: 100 }).ok, true);
  assert.equal(boxBlurRGBA(new Uint8Array(64), 4, 4, 1).length, 64);
  assert.ok(sampleCompare(new Uint8Array(16), new Uint8Array(16), { width: 2, height: 2, stride: 1 }).samples > 0);
});
