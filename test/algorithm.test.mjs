import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPackage } from "../src/package.js";
import { validateParams, generate } from "../src/algorithms/radial-petals.js";

function spec(over = {}) {
  return { seed: 42, params: { symmetry: 8, layers: 5, palette: "dorian" }, render: { target: "svg", width: 800, height: 800 }, ...over };
}

test("generate 确定性：同包两次生成 IR 逐字节一致（G3 内核层）", () => {
  const p1 = JSON.stringify(generate(buildPackage(spec()), { width: 800, height: 800 }));
  const p2 = JSON.stringify(generate(buildPackage(spec()), { width: 800, height: 800 }));
  assert.equal(p1, p2);
});

test("不同 seed 产生不同 IR", () => {
  const a = JSON.stringify(generate(buildPackage(spec({ seed: 1 })), { width: 800, height: 800 }));
  const b = JSON.stringify(generate(buildPackage(spec({ seed: 2 })), { width: 800, height: 800 }));
  assert.notEqual(a, b);
});

test("validateParams 边界：接受边界值、拒绝越界", () => {
  assert.deepEqual(validateParams({ symmetry: 3, layers: 1, palette: "nocturne" }), { symmetry: 3, layers: 1, palette: "nocturne" });
  assert.deepEqual(validateParams({ symmetry: 16, layers: 6, palette: "dorian" }), { symmetry: 16, layers: 6, palette: "dorian" });
  assert.throws(() => validateParams({ symmetry: 2 }));
  assert.throws(() => validateParams({ symmetry: 17 }));
  assert.throws(() => validateParams({ symmetry: 8.5 }));
  assert.throws(() => validateParams({ layers: 7 }));
  assert.throws(() => validateParams({ palette: "rainbow" }));
});

test("IR 指令数量符合结构预期（背景 + 每层花瓣 + 3 花心）", () => {
  const pack = buildPackage(spec());
  const ir = generate(pack, pack.render);
  const background = ir.filter((i) => i.op === "polygon" && i.points.length === 4).length;
  const paths = ir.filter((i) => i.op === "path").length;
  const hearts = ir.filter((i) => i.op === "circle").length;
  assert.equal(background, 1);
  assert.equal(paths, 5 * 8);
  assert.equal(hearts, 3);
});
