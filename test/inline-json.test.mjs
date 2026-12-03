import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { escapeInlineJSON } from "../tools/inline-json.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

test("escapeInlineJSON：转义 < 与 U+2028/U+2029，且 JSON.parse 可还原", () => {
  // 回归：只转义 "<" 时裸 U+2028 留在内联 <script> 里，es2018 引擎会把它当行终止符，
  // 整段画廊脚本 SyntaxError（骨架 id 是 1..40 任意字符，可携带该字符）。
  const value = { id: "a\u2028b\u2029c", html: "</script><b>x</b>" };
  const out = escapeInlineJSON(value);
  assert.ok(!/</.test(out), "不能出现裸 <");
  assert.ok(!/\u2028/.test(out), "不能出现裸 U+2028");
  assert.ok(!/\u2029/.test(out), "不能出现裸 U+2029");
  assert.deepEqual(JSON.parse(out), JSON.parse(JSON.stringify(value)), "转义后解析结果不变");
});

test("分发产物：内联包 JSON 已转义，且 gallery.html 按 CRLF 存储", () => {
  for (const file of ["dist/gallery.html", "dist/pwa/index.html"]) {
    const html = readFileSync(join(ROOT, file), "utf8");
    const m = /window\.__GENART_PACKAGES__ = (.*?);\r?\n<\/script>/s.exec(html);
    assert.ok(m, `${file}: 必须能抽出内联作品包`);
    assert.ok(!/\u2028|\u2029/.test(m[1]), `${file}: 内联包 JSON 不允许裸 U+2028/U+2029`);
    assert.ok(JSON.parse(m[1]).length > 0, `${file}: 内联包应可解析且非空`);
  }
  // gallery.html 在仓库里以 CRLF 存储；构建脚本必须直接写 CRLF，否则每次重建都是
  // 77 行行尾伪 diff（需要手工转换）。
  const gallery = readFileSync(join(ROOT, "dist/gallery.html"), "utf8");
  assert.ok(gallery.includes("\r\n"), "dist/gallery.html 应为 CRLF");
  assert.ok(!/[^\r]\n/.test(gallery), "dist/gallery.html 不应有裸 LF");
});