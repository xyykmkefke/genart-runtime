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
