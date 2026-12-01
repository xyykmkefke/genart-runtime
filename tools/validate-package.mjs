/**
 * 任意 .art.json 的外部校验工具（M1b 交付物）。
 *
 * 用法：
 *   node tools/validate-package.mjs <path.art.json> [<path2.art.json> ...]
 * 校验三层：
 *   1. JSON Schema（spec/genart-1.schema.json，ajv draft-07）
 *   2. 结构校验（verifyPackage：必需字段 + G2 指纹重算）
 *   3. 算法参数校验（注册表中的算法逐个跑 PARAMS_SCHEMA）
 * 退出码：全部通过 0，任一失败 1。机器读 stdout JSON 行，人类读摘要。
 */
import { readFileSync } from "node:fs";
import Ajv from "ajv";
import { verifyPackage } from "../src/package.js";
import { getAlgorithm } from "../src/algorithms/index.js";

const SCHEMA_PATH = new URL("../spec/genart-1.schema.json", import.meta.url);
const schema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8"));
const ajv = new Ajv({ allErrors: true });
const validateSchema = ajv.compile(schema);

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error("用法: node tools/validate-package.mjs <path.art.json> [...]");
  process.exit(2);
}

let allPass = true;
const results = [];

for (const file of files) {
  const entry = { file, checks: {} };
  let pack;
  try {
    pack = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    entry.checks.json_parse = { ok: false, error: e.message };
    results.push(entry);
    allPass = false;
    continue;
  }
  entry.checks.json_parse = { ok: true };

  // 1. JSON Schema
  const okSchema = validateSchema(pack);
  entry.checks.schema = okSchema
    ? { ok: true }
    : { ok: false, errors: validateSchema.errors.map((e) => `${e.instancePath} ${e.message}`) };

  // 2. 结构 + G2 指纹
  const g2 = verifyPackage(pack);
  entry.checks.structure_and_fingerprint = { ok: g2.ok, errors: g2.errors };

  // 3. 算法参数
  if (okSchema && g2.ok) {
    try {
      const algo = getAlgorithm(pack.algorithm.id);
      pack.params = algo.validateParams(pack.params); // 顺带补默认值
      entry.checks.algorithm_params = { ok: true, algorithm: `${pack.algorithm.id}@${pack.algorithm.version}` };
    } catch (e) {
      entry.checks.algorithm_params = { ok: false, error: e.message };
    }
  }

  const pass = Object.values(entry.checks).every((c) => c.ok);
  entry.pass = pass;
  if (!pass) allPass = false;
  results.push(entry);
}

console.log(JSON.stringify({ allPass, results }, null, 2));
for (const r of results) {
  console.error(`${r.pass ? "PASS" : "FAIL"}  ${r.file}`);
  for (const [name, c] of Object.entries(r.checks)) {
    if (!c.ok) console.error(`  └─ ${name}: ${c.error ?? JSON.stringify(c.errors)}`);
  }
}
process.exit(allPass ? 0 : 1);
