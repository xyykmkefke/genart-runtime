import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPackage, verifyPackage, fingerprintOf, canonicalJSON, FORMAT } from "../src/package.js";

function baseSpec() {
  return {
    seed: 42,
    params: { symmetry: 8, layers: 5, palette: "dorian" },
    render: { target: "svg", width: 800, height: 800 },
  };
}

test("buildPackage 产出完整作品包且指纹自洽", () => {
  const pack = buildPackage(baseSpec());
  assert.equal(pack.format, FORMAT);
  assert.equal(pack.algorithm.id, "radial-petals");
  assert.ok(pack.fingerprint.startsWith("sha256:"));
  assert.deepEqual(verifyPackage(pack), { ok: true, errors: [] });
});

test("指纹与键序无关（规范化生效）", () => {
  const a = { seed: 42, algorithm: { id: "x", version: "1.0.0" }, params: { p: 1, q: 2 }, render: { width: 8, height: 8 } };
  const b = { render: { height: 8, width: 8 }, params: { q: 2, p: 1 }, algorithm: { version: "1.0.0", id: "x" }, seed: 42 };
  assert.equal(fingerprintOf(a), fingerprintOf(b));
});

test("canonicalJSON 键字典序、无空格", () => {
  assert.equal(canonicalJSON({ b: 1, a: { d: 2, c: 3 } }), '{"a":{"c":3,"d":2},"b":1}');
});

test("verifyPackage 能抓住篡改（G2 门禁负例）", () => {
  const pack = buildPackage(baseSpec());
  const tampered = { ...pack, seed: 43 };
  const result = verifyPackage(tampered);
  assert.equal(result.ok, false);
  assert.ok(result.errors[0].includes("指纹不一致"));
});

test("非法 seed / render 被拒绝", () => {
  assert.throws(() => buildPackage({ ...baseSpec(), seed: 1.5 }));
  assert.throws(() => buildPackage({ ...baseSpec(), seed: -1 }));
  assert.throws(() => buildPackage({ ...baseSpec(), render: { target: "ascii", width: 8, height: 8 } }));
  assert.throws(() => buildPackage({ ...baseSpec(), render: { target: "svg", width: 0, height: 8 } }));
});

test("seed/render 上界与 schema 对齐：越界输入不能产出自家 schema 拒绝的包", () => {
  // 回归：seed > 2^32-1 会被 mulberry32 的 >>>0 截断（声明 seed 与实际随机流不符），
  // 且 schema 限 seed ≤ 4294967295、尺寸 ≤ 16384；旧实现两者都不挡。
  assert.throws(() => buildPackage({ ...baseSpec(), seed: 2 ** 32 }), /4294967295/);
  assert.throws(() => buildPackage({ ...baseSpec(), render: { target: "svg", width: 16385, height: 8 } }), /16384/);
  assert.throws(() => buildPackage({ ...baseSpec(), render: { target: "svg", width: 8, height: 16385 } }), /16384/);
  // 边界值必须仍然接受
  const edge = buildPackage({ ...baseSpec(), seed: 4294967295, render: { target: "svg", width: 16384, height: 16384 } });
  assert.equal(edge.seed, 4294967295);
  assert.equal(edge.render.width, 16384);
});

test("未知 params 字段报错（不静默吞掉）", () => {
  assert.throws(() => buildPackage({ ...baseSpec(), params: { symmetry: 8, layers: 3, palette: "dorian", extra: 1 } }));
});

test("缺省 params 自动补默认值并写进包", () => {
  const pack = buildPackage({ seed: 1, params: {}, render: { target: "svg", width: 400, height: 400 } });
  assert.deepEqual(pack.params, { symmetry: 8, layers: 5, palette: "dorian" });
});
