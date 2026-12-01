import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPackage } from "../src/package.js";
import { generate, validateParams as ffValidate } from "../src/algorithms/flow-field.js";
import { generate as pcGenerate, validateParams as pcValidate } from "../src/algorithms/packed-circles.js";
import { getAlgorithm, ALGORITHM_IDS } from "../src/algorithms/index.js";

test("注册表：三算法可取、未知 id 报错", () => {
  assert.deepEqual(ALGORITHM_IDS.sort(), ["flow-field", "packed-circles", "radial-petals"]);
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
