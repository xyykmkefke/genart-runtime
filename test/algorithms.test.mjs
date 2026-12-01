import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPackage } from "../src/package.js";
import { generate, validateParams as ffValidate } from "../src/algorithms/flow-field.js";
import { generate as pcGenerate, validateParams as pcValidate } from "../src/algorithms/packed-circles.js";
import {
  generate as mtGenerate,
  validateParams as mtValidate,
} from "../src/algorithms/mosaic-tiles.js";
import {
  generate as wlGenerate,
  validateParams as wlValidate,
} from "../src/algorithms/wave-lines.js";
import { getAlgorithm, ALGORITHM_IDS } from "../src/algorithms/index.js";

test("注册表：五算法可取、未知 id 报错", () => {
  assert.deepEqual(ALGORITHM_IDS.sort(), [
    "flow-field",
    "mosaic-tiles",
    "packed-circles",
    "radial-petals",
    "wave-lines",
  ]);
  assert.equal(getAlgorithm("flow-field").ALGORITHM.id, "flow-field");
  assert.throws(() => getAlgorithm("nope"));
});

test("buildPackage 按 algorithm id 选择算法并写入版本", () => {
  const p = buildPackage({ algorithm: "flow-field", seed: 1, params: {}, render: { target: "svg", width: 400, height: 400 } });
  assert.equal(p.algorithm.id, "flow-field");
  assert.equal(p.algorithm.version, "1.0.0");
  assert.deepEqual(p.params, { curves: 800, steps: 48, stepLen: 3, palette: "dorian" });
});

test("flow-field 确定性：同包两次生成 IR 逐字节一致", () => {
  const mk = () => generate(buildPackage({ algorithm: "flow-field", seed: 314, params: {}, render: { target: "svg", width: 400, height: 400 } }), { width: 400, height: 400 });
  assert.equal(JSON.stringify(mk()), JSON.stringify(mk()));
});

test("flow-field 参数校验：越界/未知字段报错", () => {
  assert.throws(() => ffValidate({ curves: 99 }));
  assert.throws(() => ffValidate({ stepLen: 0 }));
  assert.throws(() => ffValidate({ palette: "rainbow" }));
  assert.throws(() => ffValidate({ extra: true }));
  assert.doesNotThrow(() => ffValidate({}));
});

test("packed-circles 确定性：贪心循环不引入随机漂移", () => {
  const mk = () => pcGenerate(buildPackage({ algorithm: "packed-circles", seed: 2718, params: {}, render: { target: "svg", width: 400, height: 400 } }), { width: 400, height: 400 });
  assert.equal(JSON.stringify(mk()), JSON.stringify(mk()));
});

test("packed-circles 圆互不重叠（含 gap）", () => {
  const ir = pcGenerate(buildPackage({ algorithm: "packed-circles", seed: 5, params: { minR: 3, maxR: 24, attempts: 1200, palette: "dorian" }, render: { target: "svg", width: 400, height: 400 } }), { width: 400, height: 400 });
  const circles = ir.filter((i) => i.op === "circle");
  assert.ok(circles.length > 30, `放置圆过少: ${circles.length}`);
  const GAP = 1.5;
  for (let i = 0; i < circles.length; i++) {
    for (let j = i + 1; j < circles.length; j++) {
      const a = circles[i];
      const b = circles[j];
      const dx = a.cx - b.cx;
      const dy = a.cy - b.cy;
      const rr = a.r + b.r + GAP - 0.01; // 容忍浮点
      assert.ok(dx * dx + dy * dy >= rr * rr * 0.999, `圆 ${i} 与 ${j} 重叠`);
    }
  }
});

test("packed-circles 参数校验：minR < maxR", () => {
  assert.throws(() => pcValidate({ minR: 10, maxR: 5 }));
  assert.doesNotThrow(() => pcValidate({}));
});

// —— M4 新算法 ——

function pack(algo, params, size = 800) {
  return buildPackage({
    algorithm: algo,
    seed: 42,
    params,
    render: { target: "svg", width: size, height: size },
  });
}

test("mosaic-tiles 确定性：同包两次生成 IR 逐字节一致", () => {
  const mk = () => JSON.stringify(mtGenerate(pack("mosaic-tiles", {}), { width: 800, height: 800 }));
  assert.equal(mk(), mk());
});

test("mosaic-tiles 瓦片顶点全部在画布内且为四边形", () => {
  const ir = mtGenerate(pack("mosaic-tiles", { cols: 20, rows: 20 }), { width: 800, height: 800 });
  const tiles = ir.filter((i) => i.op === "polygon");
  // 背景 1 个 + 瓦片应占绝大多数格子（skipRate=0.12 → 期望 ~352 片）
  assert.ok(tiles.length > 300, `瓦片过少: ${tiles.length}`);
  for (const t of tiles) {
    assert.equal(t.points.length, 4);
    for (const p of t.points) {
      assert.ok(p.x >= 0 && p.x <= 800 && p.y >= 0 && p.y <= 800, `顶点出界: ${JSON.stringify(p)}`);
    }
  }
});

test("mosaic-tiles 参数校验：越界/未知字段报错", () => {
  assert.throws(() => mtValidate({ cols: 7 }));
  assert.throws(() => mtValidate({ skipRate: 0.9 }));
  assert.throws(() => mtValidate({ palette: "neon" }));
  assert.throws(() => mtValidate({ extra: 1 }));
  assert.doesNotThrow(() => mtValidate({}));
});

test("wave-lines 确定性：同包两次生成 IR 逐字节一致", () => {
  const mk = () => JSON.stringify(wlGenerate(pack("wave-lines", {}), { width: 800, height: 800 }));
  assert.equal(mk(), mk());
});

test("wave-lines 全部顶点含半宽收缩仍在画布内（G6 预演）", () => {
  const specs = [
    {},
    { rows: 40, waves: 5, amplitude: 22, thickness: 5, palette: "nocturne" },
    { rows: 12, waves: 2, amplitude: 40, thickness: 8 },
  ];
  for (const params of specs) {
    const ir = wlGenerate(pack("wave-lines", params), { width: 800, height: 800 });
    const paths = ir.filter((i) => i.op === "path");
    assert.equal(paths.length, params.rows ?? 22);
    for (const p of paths) {
      const margin = p.stroke_width / 2;
      for (const s of p.segments) {
        const pts =
          s.c === "Q"
            ? [
                { x: s.cx, y: s.cy },
                { x: s.x, y: s.y },
              ]
            : [{ x: s.x, y: s.y }];
        for (const pt of pts) {
          assert.ok(
            pt.x >= margin - 0.5 && pt.x <= 800 - margin + 0.5 && pt.y >= margin - 0.5 && pt.y <= 800 - margin + 0.5,
            `顶点越界(含半宽 ${margin}): ${JSON.stringify(pt)}`
          );
        }
      }
      assert.ok(["butt", "round", "square"].includes(p.linecap), `非法 linecap: ${p.linecap}`);
      assert.ok(p.stroke_width > 0);
    }
  }
});

test("wave-lines 参数校验：越界/未知字段报错", () => {
  assert.throws(() => wlValidate({ rows: 5 }));
  assert.throws(() => wlValidate({ waves: 1 }));
  assert.throws(() => wlValidate({ thickness: 0 }));
  assert.throws(() => wlValidate({ extra: true }));
  assert.doesNotThrow(() => wlValidate({}));
});
