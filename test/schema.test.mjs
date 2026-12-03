import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import Ajv from "ajv";
import { buildPackage, canonicalJSON } from "../src/package.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const schema = JSON.parse(readFileSync(new URL("../spec/genart-1.schema.json", import.meta.url), "utf8"));
const ajv = new Ajv({ allErrors: true });
const validate = ajv.compile(schema);

function validPack() {
  return JSON.parse(canonicalJSON(buildPackage({
    seed: 42,
    params: { symmetry: 8, layers: 5, palette: "dorian" },
    render: { target: "svg", width: 800, height: 800 },
  })));
}

test("schema：合法作品包通过", () => {
  assert.equal(validate(validPack()), true, JSON.stringify(validate.errors));
});

test("schema：三个内置算法的包都能通过", () => {
  for (const [algo, params] of [
    ["radial-petals", { symmetry: 8, layers: 5, palette: "dorian" }],
    ["flow-field", { curves: 800, steps: 48, stepLen: 3, palette: "nocturne" }],
    ["packed-circles", { minR: 3, maxR: 20, attempts: 3000, palette: "dorian" }],
  ]) {
    const p = JSON.parse(canonicalJSON(buildPackage({ algorithm: algo, seed: 1, params, render: { target: "canvas", width: 400, height: 400 } })));
    assert.equal(validate(p), true, `${algo}: ${JSON.stringify(validate.errors)}`);
  }
});

test("schema：format 错误 / 缺字段 / 坏指纹格式被抓", () => {
  let p = validPack();
  p.format = "genart/2";
  assert.equal(validate(p), false);

  p = validPack();
  delete p.seed;
  assert.equal(validate(p), false);

  p = validPack();
  p.fingerprint = "md5:abc";
  assert.equal(validate(p), false);

  p = validPack();
  p.render.width = 0;
  assert.equal(validate(p), false);

  p = validPack();
  p.extra = true;
  assert.equal(validate(p), false, "additionalProperties=false 应拒绝未知顶层字段");

  p = validPack();
  p.algorithm.id = "Bad_ID";
  assert.equal(validate(p), false);
});

test("tools/validate-package.mjs：示例包全过、篡改包被抓（端到端）", () => {
  const tmp = mkdtempSync(join(tmpdir(), "genart-"));
  const good = join(tmp, "good.art.json");
  writeFileSync(good, canonicalJSON(validPack()));
  const out = execFileSync(process.execPath, ["tools/validate-package.mjs", good], { cwd: ROOT });
  const report = JSON.parse(out.toString());
  assert.equal(report.allPass, true);

  const bad = join(tmp, "bad.art.json");
  const tampered = validPack();
  tampered.seed = 43; // 指纹不再匹配
  writeFileSync(bad, JSON.stringify(tampered));
  let failed = false;
  try {
    execFileSync(process.execPath, ["tools/validate-package.mjs", bad], { cwd: ROOT });
  } catch {
    failed = true;
  }
  assert.ok(failed, "指纹不匹配的包必须让 CLI 退出码非 0");
});

test("schema：全部已注册算法的作品包都能通过（骨架/动画回归）", () => {
  // 回归：buildPackage 曾把 ALGORITHM 里的 name/schema 元数据整包展开进 pack.algorithm，
  // 导致 skeleton-flat / skeleton-combo 的作品包违反 additionalProperties:false，
  // tools/validate-package.mjs 对自带示例包报 FAIL。这里有 10 个算法的覆盖。
  const cat = JSON.parse(readFileSync(join(ROOT, "examples/skeletons/cat.json"), "utf8"));
  const bot = JSON.parse(readFileSync(join(ROOT, "examples/skeletons/bot.json"), "utf8"));
  const cases = [
    ["radial-petals", {}, undefined],
    ["flow-field", {}, undefined],
    ["packed-circles", {}, undefined],
    ["mosaic-tiles", {}, undefined],
    ["wave-lines", {}, undefined],
    ["voronoi-shards", {}, undefined],
    ["bezier-ribbons", {}, undefined],
    ["orbit-petals", {}, { fps: 30, frames: 120 }],
    ["skeleton-flat", { skeleton: cat }, undefined],
    ["skeleton-combo", { skeletons: [cat, bot] }, undefined],
  ];
  for (const [algorithm, params, animation] of cases) {
    const pack = JSON.parse(
      canonicalJSON(
        buildPackage({ algorithm, seed: 42, params, render: { target: "svg", width: 200, height: 200 }, animation })
      )
    );
    assert.equal(validate(pack), true, `${algorithm}: ${JSON.stringify(validate.errors)}`);
    assert.deepEqual(Object.keys(pack.algorithm).sort(), ["id", "version"], `${algorithm} 的 algorithm 只应含 id/version`);
  }
});
