import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

test("PWA 实验室只列可仅凭 palette/seed 构建的算法", () => {
  // 回归：下拉曾直接遍历 ALGORITHM_IDS（10 个），skeleton-flat/combo 选中后必抛
  // 「必须提供 params.skeleton」/「2–4 个骨架」，随机种子按钮同样无效。
  const html = readFileSync(join(ROOT, "dist/pwa/index.html"), "utf8");
  const select = /<select id="lab-algo">([\s\S]*?)<\/select>/.exec(html);
  assert.ok(select, "index.html 必须有 lab-algo 下拉");
  const ids = [...select[1].matchAll(/value="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, [
    "radial-petals",
    "flow-field",
    "packed-circles",
    "mosaic-tiles",
    "wave-lines",
    "voronoi-shards",
    "bezier-ribbons",
    "orbit-petals",
  ]);
  assert.ok(!ids.includes("skeleton-flat") && !ids.includes("skeleton-combo"));
});

test("画廊不因实验室过滤而丢作品，且卡片有骨架算法中文名", () => {
  const gallery = readFileSync(join(ROOT, "dist/gallery.html"), "utf8");
  const m = /window\.__GENART_PACKAGES__ = (.*?);\r?\n<\/script>/s.exec(gallery);
  assert.ok(m, "gallery.html 应能抽出内联作品包");
  const packs = JSON.parse(m[1]);
  const algos = new Set(packs.map((p) => p.algorithm.id));
  assert.ok(algos.has("skeleton-flat"), "画廊仍需包含骨架扁平插画");
  assert.ok(algos.has("skeleton-combo"), "画廊仍需包含多主体组合");
  // labelOf 的中文名被打进 bundle（两份分发同源）。esbuild 默认 charset=ascii，
  // 会输出 \uXXXX 转义，所以两种形态都接受。
  const escapes = (s) => [...s].map((c) => "\\u" + c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")).join("");
  for (const file of ["dist/pwa/runtime.js", "dist/gallery.html"]) {
    const text = readFileSync(join(ROOT, file), "utf8");
    for (const name of ["骨架扁平插画", "骨架多主体插画"]) {
      assert.ok(text.includes(name) || text.includes(escapes(name)), `${file}: 缺展示名 ${name}`);
    }
  }
});