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
  // 容器入参：null/undefined/数组旧实现抛裸 destructure / read TypeError。
  for (const bad of [null, undefined, []]) {
    assert.throws(() => buildPackage(bad), /buildPackage: options 必须是对象/);
    assert.throws(() => fingerprintOf(bad), /fingerprintOf: 参数必须是对象/);
  }
});

test("verifyPackage 对非对象入参返回错误报告而非裸 TypeError", () => {
  for (const bad of [null, undefined, [], "x"]) {
    assert.deepEqual(verifyPackage(bad), { ok: false, errors: ["pack 必须是对象"] });
  }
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

test("verifyPackage 拒绝 schema 级非法字段（类型/范围），不只查字段存在", () => {
  // 回归：旧实现只查必需字段存在 + 指纹；seed 字符串、width 0、target png 等
  // 只要指纹自洽就 ok:true，随后渲染会静默降级或 NaN。
  const tamper = (fn) => {
    const p = JSON.parse(canonicalJSON(buildPackage(baseSpec())));
    fn(p);
    p.fingerprint = fingerprintOf(p); // 保证专测类型/范围，而不是指纹
    return verifyPackage(p);
  };
  const cases = [
    ["seed 字符串", (p) => { p.seed = "42"; }, /seed/],
    ["seed 超 32 位", (p) => { p.seed = 2 ** 32; }, /seed/],
    ["width 0", (p) => { p.render.width = 0; }, /render\.width/],
    ["width 字符串", (p) => { p.render.width = "800"; }, /render\.width/],
    ["target 非法", (p) => { p.render.target = "png"; }, /render\.target/],
    ["algorithm 缺 version", (p) => { delete p.algorithm.version; }, /algorithm\.version/],
    ["params 非对象", (p) => { p.params = []; }, /params/],
  ];
  for (const [name, fn, re] of cases) {
    const r = tamper(fn);
    assert.equal(r.ok, false, `${name} 必须被拒绝`);
    assert.ok(r.errors.some((e) => re.test(e)), `${name} 的错误应指向字段: ${r.errors.join("; ")}`);
  }
  // 合法包仍然通过
  assert.deepEqual(verifyPackage(buildPackage(baseSpec())), { ok: true, errors: [] });
});

test("缺省 params 自动补默认值并写进包", () => {
  const pack = buildPackage({ seed: 1, params: {}, render: { target: "svg", width: 400, height: 400 } });
  assert.deepEqual(pack.params, { symmetry: 8, layers: 5, palette: "dorian" });
});

test("verifyPackage 对齐 schema/G1：id、algorithm.id 与 animation 能力", () => {
  // 差分实测（ajv vs verifyPackage）曾有三处分歧：id 数字/空串、algorithm.id 大写、
  // 静态算法声明 animation（spec §4 要求 G1 拒绝）以及未注册算法。
  const tamper = (mut) => {
    const p = JSON.parse(canonicalJSON(buildPackage(baseSpec())));
    mut(p);
    p.fingerprint = fingerprintOf(p);
    return verifyPackage(p);
  };
  for (const [name, mut, re] of [
    ["id 数字", (p) => { p.id = 123; }, /id/],
    ["id 空串", (p) => { p.id = ""; }, /id/],
    ["algorithm.id 大写", (p) => { p.algorithm.id = "Bad_ID"; }, /algorithm\.id/],
  ]) {
    const r = tamper(mut);
    assert.equal(r.ok, false, `${name} 必须被拒绝`);
    assert.ok(r.errors.some((e) => re.test(e)), `${name}: ${r.errors.join("; ")}`);
  }
  // animation + 无 generateFrame 的算法
  const staticPack = JSON.parse(
    canonicalJSON(buildPackage({ algorithm: "packed-circles", seed: 1, params: {}, render: { target: "svg", width: 100, height: 100 } }))
  );
  staticPack.animation = { fps: 30, frames: 60 };
  staticPack.fingerprint = fingerprintOf(staticPack);
  const anim = verifyPackage(staticPack);
  assert.equal(anim.ok, false);
  assert.ok(anim.errors.some((e) => /generateFrame/.test(e)), anim.errors.join("; "));
  // 未注册算法
  const unknown = JSON.parse(canonicalJSON(buildPackage(baseSpec())));
  unknown.algorithm = { id: "not-registered", version: "1.0.0" };
  unknown.fingerprint = fingerprintOf(unknown);
  const unk = verifyPackage(unknown);
  assert.equal(unk.ok, false);
  assert.ok(unk.errors.some((e) => /未知算法/.test(e)), unk.errors.join("; "));
  // 正常包仍然通过
  assert.deepEqual(verifyPackage(buildPackage(baseSpec())), { ok: true, errors: [] });
});
