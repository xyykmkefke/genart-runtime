/**
 * S2 骨架算法测试：schema 校验 / 确定性 / 同骨架异 seed 换外衣 / 门禁预演。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { buildPackage } from "../src/package.js";
import { validateSkeleton } from "../src/skeleton.js";
import { validateIR } from "../src/ir.js";
import { getAlgorithm, ALGORITHM_IDS } from "../src/algorithms/index.js";
import { generate as sfGenerate, validateParams as sfValidate } from "../src/algorithms/skeleton-flat.js";
import { checkContrast, checkBounds } from "../src/gates.js";

const HERE = join(dirname(fileURLToPath(import.meta.url)), "..");
const catSkeleton = JSON.parse(readFileSync(join(HERE, "examples/skeletons/cat.json"), "utf8"));
const botSkeleton = JSON.parse(readFileSync(join(HERE, "examples/skeletons/bot.json"), "utf8"));

const RENDER = { target: "svg", width: 800, height: 800 };

function catPack(seed, params = {}) {
  return buildPackage({ algorithm: "skeleton-flat", seed, params: { skeleton: catSkeleton, ...params }, render: RENDER });
}

// —— schema 校验 ——

test("骨架校验：两个示范骨架合法且被深拷贝", () => {
  for (const sk of [catSkeleton, botSkeleton]) {
    const clean = validateSkeleton(sk);
    assert.equal(clean.parts.length, sk.parts.length);
    // 深拷贝：改原件不影响校验结果
    clean.parts[0].id = "tampered";
    assert.notEqual(clean.parts[0].id, sk.parts[0].id);
  }
});

test("骨架校验：未知字段 / 未知 role / 出界坐标 / 坏形状全部拒绝", () => {
  assert.throws(() => validateSkeleton({ ...catSkeleton, extra: 1 }));
  assert.throws(() =>
    validateSkeleton({
      canvas: { width: 800, height: 800 },
      parts: [{ id: "x", role: "tail", width: 5, segments: [{ c: "M", x: 10, y: 10 }, { c: "L", x: 20, y: 20 }] }],
    })
  );
  assert.throws(() =>
    validateSkeleton({
      canvas: { width: 800, height: 800 },
      parts: [{ id: "x", role: "body", width: 5, segments: [{ c: "M", x: 850, y: 10 }, { c: "L", x: 20, y: 20 }] }],
    })
  );
  assert.throws(() =>
    validateSkeleton({
      canvas: { width: 800, height: 800 },
      parts: [{ id: "x", role: "body", shape: { type: "triangle", cx: 1, cy: 1 } }],
    })
  );
  assert.throws(() =>
    validateSkeleton({
      canvas: { width: 800, height: 800 },
      parts: [{ id: "x", role: "body", shape: { type: "ellipse", cx: 400, cy: 300, rx: 0, ry: 10 } }],
    })
  );
  assert.throws(() =>
    validateSkeleton({
      canvas: { width: 800, height: 800 },
      parts: [
        { id: "dup", role: "body", width: 5, segments: [{ c: "M", x: 1, y: 1 }, { c: "L", x: 2, y: 2 }] },
        { id: "dup", role: "body", width: 5, segments: [{ c: "M", x: 1, y: 1 }, { c: "L", x: 2, y: 2 }] },
      ],
    })
  );
});

test("skeleton-flat 参数校验：缺骨架 / 未知字段 / jitter 越界报错", () => {
  assert.throws(() => sfValidate({}));
  assert.throws(() => sfValidate({ skeleton: catSkeleton, extra: 1 }));
  assert.throws(() => sfValidate({ skeleton: catSkeleton, jitter: 9 }));
  assert.throws(() => sfValidate({ skeleton: catSkeleton, palette: "neon" }));
  const clean = sfValidate({ skeleton: catSkeleton });
  assert.equal(clean.palette, "dorian");
  assert.equal(clean.jitter, 2);
});

// —— 确定性与「换外衣」 ——

test("skeleton-flat 确定性：同包两次生成 IR 逐字节一致", () => {
  const pack = catPack(42);
  const mk = () => JSON.stringify(sfGenerate(pack, RENDER));
  assert.equal(mk(), mk());
});

test("同骨架异 seed → 换外衣：IR 形状层一致而颜色不同", () => {
  const irA = sfGenerate(catPack(42), RENDER);
  const irB = sfGenerate(catPack(2026), RENDER);
  const irC = sfGenerate(catPack(7), RENDER);
  const strs = new Set([JSON.stringify(irA), JSON.stringify(irB), JSON.stringify(irC)]);
  assert.equal(strs.size, 3, "三个 seed 应产生三份不同 IR");
  // 部件结构（op 序列与几何数量）应一致——只有颜色/细节抖动不同
  const sig = (ir) => ir.map((i) => i.op).join(",");
  assert.equal(sig(irA), sig(irB));
});

test("同骨架同 seed 异 palette → 亦可换外衣且全部过门禁", () => {
  for (const palette of ["dorian", "nocturne", "aubade", "rhapsody", "reverie"]) {
    const ir = sfGenerate(catPack(42, { palette }), RENDER);
    validateIR(ir, RENDER);
    const g5 = checkContrast(ir);
    assert.ok(g5.ok, `${palette} 应过 G5（min=${g5.minRatio}, strongShare=${g5.strongShare}）`);
    const g6 = checkBounds(ir, RENDER);
    assert.ok(g6.ok, `${palette} 应过 G6`);
  }
});

test("bot 骨架：第二主体证一般性，全调色板过 G5/G6", () => {
  for (const palette of ["dorian", "aubade", "reverie"]) {
    const pack = buildPackage({
      algorithm: "skeleton-flat",
      seed: 42,
      params: { skeleton: botSkeleton, palette },
      render: RENDER,
    });
    const ir = sfGenerate(pack, RENDER);
    validateIR(ir, RENDER);
    assert.ok(checkContrast(ir).ok, `${palette} bot G5`);
    assert.ok(checkBounds(ir, RENDER).ok, `${palette} bot G6`);
  }
});

test("骨架进 params → 参与指纹：改骨架一处即换指纹", () => {
  const p1 = catPack(42);
  const tweaked = structuredClone(catSkeleton);
  tweaked.parts.find((p) => p.id === "head").shape.cy = 302;
  const p2 = buildPackage({
    algorithm: "skeleton-flat",
    seed: 42,
    params: { skeleton: tweaked },
    render: RENDER,
  });
  assert.notEqual(p1.fingerprint, p2.fingerprint);
});

test("构建期拒绝坏骨架与无 generateFrame 的 animation 声明", () => {
  assert.throws(() => buildPackage({ algorithm: "skeleton-flat", seed: 1, params: {}, render: RENDER }));
  assert.throws(() =>
    buildPackage({
      algorithm: "skeleton-flat",
      seed: 1,
      params: { skeleton: catSkeleton },
      render: RENDER,
      animation: { fps: 30, frames: 60 },
    })
  );
});

// ————— P3a: rect shape（轴对齐矩形） —————

test("rect shape：合法矩形过校验并渲染为 4 点 polygon", async () => {
  const { validateSkeleton } = await import("../src/skeleton.js");
  const { getAlgorithm } = await import("../src/algorithms/index.js");
  const sk = {
    canvas: { width: 400, height: 400 },
    parts: [{ id: "box", role: "body", shape: { type: "rect", x: 100, y: 120, w: 200, h: 150 } }],
  };
  const clean = validateSkeleton(sk);
  assert.equal(clean.parts[0].shape.w, 200);
  const pack = buildPackage({ algorithm: "skeleton-flat", seed: 42, params: { skeleton: sk }, render: RENDER });
  const ir = getAlgorithm("skeleton-flat").generate(pack, pack.render);
  const poly = ir.find((i) => i.op === "polygon");
  assert.ok(poly && poly.points.length === 4, "rect 应映射为 4 点 polygon");
  assert.ok(poly.fill, "rect 是 fill 部件");
});

test("rect shape：负尺寸与出界拒绝", async () => {
  const { validateSkeleton } = await import("../src/skeleton.js");
  const base = () => ({
    canvas: { width: 400, height: 400 },
    parts: [{ id: "box", role: "body", shape: { type: "rect", x: 100, y: 100, w: 100, h: 100 } }],
  });
  const neg = base();
  neg.parts[0].shape.w = -5;
  assert.throws(() => validateSkeleton(neg), /w\/h 必须为正/);
  const out = base();
  out.parts[0].shape.x = 350;
  out.parts[0].shape.w = 100; // 350+100 > 400
  assert.throws(() => validateSkeleton(out), /矩形超出画布/);
  const unknown = base();
  unknown.parts[0].shape.type = "hexagon";
  assert.throws(() => validateSkeleton(unknown), /未知 shape\.type/);
});

test("rect 骨架（house）门禁：G5/G6 全过", async () => {
  const { checkContrast, checkBounds } = await import("../src/gates.js");
  const house = JSON.parse(readFileSync(join(HERE, "examples", "skeletons", "house.json"), "utf8"));
  const pack = buildPackage({ algorithm: "skeleton-flat", seed: 42, params: { skeleton: house }, render: RENDER });
  const ir = getAlgorithm("skeleton-flat").generate(pack, pack.render);
  assert.ok(checkContrast(ir).ok, "house G5");
  assert.ok(checkBounds(ir, RENDER).ok, "house G6");
});

test("stroke 贴边：schema 合法骨架的描边墨迹也不得越界（非 jitter 角色同样夹取）", () => {
  // 回归：旧实现只在 whisker/line 上按半宽夹取，body/stripe/soft 贴边时端点停在 5/795
  // 而 width=40 → G6 报 x=5 margin=20。随机合法骨架 300 例里命中 22 例。
  const sk = {
    canvas: { width: 800, height: 800 },
    parts: [{ id: "edge", role: "body", width: 40, segments: [{ c: "M", x: 5, y: 400 }, { c: "L", x: 795, y: 400 }] }],
  };
  validateSkeleton(sk); // schema 本身合法
  const pack = buildPackage({ algorithm: "skeleton-flat", seed: 42, params: { skeleton: sk }, render: RENDER });
  const ir = getAlgorithm("skeleton-flat").generate(pack, pack.render);
  validateIR(ir, RENDER);
  const g6 = checkBounds(ir, RENDER);
  assert.ok(g6.ok, `描边墨迹越界: ${JSON.stringify(g6.violations)}`);
  // square 线帽的角点距端点 √2·half，只按半宽夹取会少算 0.414·half（G6 收紧后随机 300 例命中 3 例）。
  const skSq = {
    canvas: { width: 800, height: 800 },
    parts: [{ id: "edge", role: "body", width: 40, linecap: "square", segments: [{ c: "M", x: 5, y: 400 }, { c: "L", x: 795, y: 400 }] }],
  };
  validateSkeleton(skSq);
  const packSq = buildPackage({ algorithm: "skeleton-flat", seed: 42, params: { skeleton: skSq }, render: RENDER });
  const irSq = getAlgorithm("skeleton-flat").generate(packSq, packSq.render);
  validateIR(irSq, RENDER);
  const g6sq = checkBounds(irSq, RENDER);
  assert.ok(g6sq.ok, `square 帽墨迹越界: ${JSON.stringify(g6sq.violations)}`);
});

// ————— P3b: skeleton-combo 多主体（骨架数组并排） —————

import { generate as scGenerate, validateParams as scValidate } from "../src/algorithms/skeleton-combo.js";

function comboPack(seed, params) {
  return buildPackage({ algorithm: "skeleton-combo", seed, params, render: RENDER });
}

test("combo validateParams：2–4 骨架必需、非法骨架带序号报错、gap/jitter 边界", () => {
  assert.throws(() => scValidate({}), /2–4 个骨架/);
  assert.throws(() => scValidate({ skeletons: [catSkeleton] }), /2–4 个骨架/);
  const five = [catSkeleton, botSkeleton, catSkeleton, botSkeleton, catSkeleton];
  assert.throws(() => scValidate({ skeletons: five }), /2–4 个骨架/);
  assert.throws(() => scValidate({ skeletons: [catSkeleton, { canvas: { width: 10 }, parts: [] }] }), /skeletons\[1\]/);
  assert.doesNotThrow(() => scValidate({ skeletons: [catSkeleton, botSkeleton] }));
  assert.throws(() => scValidate({ skeletons: [catSkeleton, botSkeleton], gap: -1 }), /gap/);
  assert.throws(() => scValidate({ skeletons: [catSkeleton, botSkeleton], gap: 300 }), /gap/);
});

test("combo generate：确定性指纹 + 顺序/种子敏感", () => {
  const p1 = comboPack(42, { skeletons: [catSkeleton, botSkeleton], palette: "dorian" });
  const p2 = comboPack(42, { skeletons: [catSkeleton, botSkeleton], palette: "dorian" });
  assert.equal(p1.fingerprint, p2.fingerprint, "同输入逐字节一致");
  const swapped = comboPack(42, { skeletons: [botSkeleton, catSkeleton], palette: "dorian" });
  assert.notEqual(p1.fingerprint, swapped.fingerprint, "主体顺序进指纹");
  const otherSeed = comboPack(7, { skeletons: [catSkeleton, botSkeleton], palette: "dorian" });
  assert.notEqual(p1.fingerprint, otherSeed.fingerprint, "seed 进指纹");
});

test("combo 几何：主体不越子视口、分隔带无坐标（gap=40, n=2）", () => {
  const pack = comboPack(42, { skeletons: [catSkeleton, botSkeleton], palette: "dorian", gap: 40, jitter: 0 });
  const ir = scGenerate(pack, pack.render);
  const lo = 380, hi = 420; // 子视口 [0,380] 与 [420,800] 之间的分隔带
  const inGap = ir.slice(1).some((inst) => {
    const xs = [];
    if (inst.points) for (const p of inst.points) xs.push(p.x);
    if (inst.segments) for (const sgm of inst.segments) xs.push(sgm.x, sgm.cx ?? sgm.x);
    if (inst.cx !== undefined) xs.push(inst.cx + inst.r, inst.cx - inst.r);
    return xs.some((x) => x > lo && x < hi);
  });
  assert.equal(inGap, false, "除背景外无坐标落入分隔带");
});

test("combo 门禁：G5 对比度与 G6 出界全过", () => {
  // checkContrast/checkBounds 已在文件顶部导入
  const pack = comboPack(42, { skeletons: [catSkeleton, botSkeleton], palette: "dorian" });
  const ir = scGenerate(pack, pack.render);
  assert.ok(checkContrast(ir).ok, "combo G5");
  assert.ok(checkBounds(ir, RENDER).ok, "combo G6");
});

test("combo layout=column：上下排列、分隔带无坐标、layout 进指纹", () => {
  // column: 沿 y 轴切（gap=40 → 分隔带 [380,420]），子视口 [0,380] 与 [420,800]
  const pack = comboPack(42, { skeletons: [catSkeleton, botSkeleton], palette: "dorian", layout: "column", gap: 40, jitter: 0 });
  const ir = scGenerate(pack, pack.render);
  const lo = 380, hi = 420;
  const inGap = ir.slice(1).some((inst) => {
    const ys = [];
    if (inst.points) for (const p of inst.points) ys.push(p.y);
    if (inst.segments) for (const sgm of inst.segments) ys.push(sgm.y, sgm.cy ?? sgm.y);
    if (inst.cy !== undefined) ys.push(inst.cy + inst.r, inst.cy - inst.r);
    return ys.some((y) => y > lo && y < hi);
  });
  assert.equal(inGap, false, "column 除背景外无 y 坐标落入分隔带");
  const rowPack = comboPack(42, { skeletons: [catSkeleton, botSkeleton], palette: "dorian", layout: "row", gap: 40 });
  assert.notEqual(pack.fingerprint, rowPack.fingerprint, "layout 进指纹");
  assert.throws(() => scValidate({ skeletons: [catSkeleton, botSkeleton], layout: "diagonal" }), /layout/);
});
