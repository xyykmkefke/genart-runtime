import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { pwaCacheName } from "../tools/pwa-cache-name.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

test("pwaCacheName：内容/路径变化换新名，输入顺序无关", () => {
  const a = pwaCacheName([{ path: "a.js", bytes: "x" }, { path: "b.js", bytes: "y" }]);
  const b = pwaCacheName([{ path: "b.js", bytes: "y" }, { path: "a.js", bytes: "x" }]);
  const c = pwaCacheName([{ path: "a.js", bytes: "x2" }, { path: "b.js", bytes: "y" }]);
  assert.match(a, /^genart-pwa-[0-9a-f]{8}$/);
  assert.equal(a, b, "顺序不应影响缓存名");
  assert.notEqual(a, c, "内容变化必须换新名（否则 SW 不更新）");
});

test("dist/pwa/sw.js：缓存名与预缓存资产哈希一致，且生命周期健壮", () => {
  // 回归：CACHE 曾是常量 genart-pwa-v1 → 重建后 sw.js 字节不变、客户端不更新。
  const sw = readFileSync(join(ROOT, "dist/pwa/sw.js"), "utf8");
  const m = /var CACHE = "([^"]+)"/.exec(sw);
  assert.ok(m, "sw.js 必须有 CACHE 常量");
  const files = ["index.html", "runtime.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png"]
    .map((p) => ({ path: p, bytes: readFileSync(join(ROOT, "dist/pwa", p)) }));
  assert.equal(m[1], pwaCacheName(files), "CACHE 必须等于预缓存资产内容哈希");
  // install 容忍部分失败；activate 只清本应用缓存；put 有 catch
  assert.ok(sw.includes("allSettled"), "install 应容忍部分预缓存失败");
  assert.ok(sw.includes('k.indexOf(CACHE_PREFIX) === 0'), "activate 应只清理 genart-pwa- 前缀");
  assert.ok(/c\.put\(e\.request, copy\); \}\)\.catch\(function \(\) \{\}\)/.test(sw), "cache.put 失败不应成为 unhandled rejection");
});