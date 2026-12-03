/**
 * 画廊核验：从 dist/gallery.html 抽取内嵌作品包 → G2 指纹校验 → 渲染缩略拼图。
 * 核验的是实际交付物（不是重新生成一份），防"包构建成功但内联坏了"的静默失败。
 * 用法：node tools/gallery-preview.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas } from "@napi-rs/canvas";

import { verifyPackage } from "../src/package.js";
import { getAlgorithm } from "../src/algorithms/index.js";
import { renderCanvas } from "../src/renderers/canvas.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(join(ROOT, "dist", "gallery.html"), "utf8");

// 抽取 window.__GENART_PACKAGES__ = [...] 的 JSON
// 行尾容忍 CRLF：dist/gallery.html 在仓库里以 CRLF 存储（构建时按文件写回），
// 只认 \n 会让 Windows 检出后的校验直接误报「产物损坏」。
const m = /window\.__GENART_PACKAGES__ = (\[.*?\]);\r?\n<\/script>/s.exec(html);
if (!m) throw new Error("gallery.html 中未找到内嵌作品包——构建产物可能损坏");
const packs = JSON.parse(m[1]);
console.log(`内嵌作品包: ${packs.length} 个`);

// 逐包 G2 指纹校验
let allOk = true;
const THUMB = 160;
const COLS = 5;
const rows = Math.ceil(packs.length / COLS);
const sheet = createCanvas(COLS * (THUMB + 6) + 6, rows * (THUMB + 6) + 6);
const sctx = sheet.getContext("2d");
sctx.fillStyle = "#0b0e12";
sctx.fillRect(0, 0, sheet.width, sheet.height);

packs.forEach((pack, i) => {
  const g2 = verifyPackage(pack);
  const label = `${pack.algorithm.id}#${pack.seed}`;
  if (!g2.ok) {
    console.log(`  ✗ ${label} 指纹校验失败: ${g2.errors.join("; ")}`);
    allOk = false;
  }
  const algo = getAlgorithm(pack.algorithm.id);
  const ir = algo.generate(pack, pack.render);
  const c = createCanvas(THUMB, THUMB);
  const ctx = c.getContext("2d");
  ctx.scale(THUMB / pack.render.width, THUMB / pack.render.height);
  renderCanvas(ir, ctx, pack.render);
  const x = 6 + (i % COLS) * (THUMB + 6);
  const y = 6 + Math.floor(i / COLS) * (THUMB + 6);
  sctx.drawImage(c, x, y);
  console.log(`  ✓ ${label} (${pack.id})`);
});

writeFileSync(join(ROOT, "examples", "gallery-preview.png"), await sheet.encode("png"));
console.log(allOk ? `指纹校验全部通过` : `指纹校验有失败！`);
console.log(`产物: examples/gallery-preview.png (${COLS}×${rows} 网格)`);
process.exit(allOk ? 0 : 1);
