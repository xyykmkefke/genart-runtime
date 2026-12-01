/**
 * M3 画廊构建：esbuild 打包浏览器入口 → 注入单文件 dist/gallery.html。
 *
 * 单文件原则（立项方案 §2："一个 HTML 打开即用"）：JS 内联、作品包内联、
 * 无外部请求——双击打开或任意静态托管都能用，也方便整页分享。
 *
 * 运行：node tools/build-gallery.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

import { buildPackage, canonicalJSON } from "../src/package.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
mkdirSync(DIST, { recursive: true });

/** 画廊展品：八算法，静态七算法 × 4 + 动画算法 × 4（确定性生成）。 */
function curatedPackages() {
  const specs = [
    { algorithm: "radial-petals", seed: 42, params: { symmetry: 8, layers: 5, palette: "dorian" } },
    { algorithm: "radial-petals", seed: 2026, params: { symmetry: 12, layers: 3, palette: "nocturne" } },
    { algorithm: "radial-petals", seed: 7, params: { symmetry: 5, layers: 6, palette: "dorian" } },
    { algorithm: "radial-petals", seed: 9999, params: { symmetry: 16, layers: 2, palette: "rhapsody" } },
    { algorithm: "flow-field", seed: 42, params: { curves: 800, steps: 48, stepLen: 3, palette: "dorian" } },
    { algorithm: "flow-field", seed: 314, params: { curves: 1200, steps: 64, stepLen: 2.5, palette: "reverie" } },
    { algorithm: "flow-field", seed: 88, params: { curves: 500, steps: 32, stepLen: 4, palette: "dorian" } },
    { algorithm: "flow-field", seed: 2048, params: { curves: 300, steps: 96, stepLen: 2, palette: "nocturne" } },
    { algorithm: "packed-circles", seed: 42, params: { minR: 3, maxR: 20, attempts: 3000, palette: "nocturne" } },
    { algorithm: "packed-circles", seed: 2718, params: { minR: 4, maxR: 32, attempts: 2500, palette: "aubade" } },
    { algorithm: "packed-circles", seed: 1618, params: { minR: 2, maxR: 14, attempts: 4000, palette: "dorian" } },
    { algorithm: "packed-circles", seed: 7, params: { minR: 5, maxR: 40, attempts: 1500, palette: "nocturne" } },
    { algorithm: "mosaic-tiles", seed: 42, params: {} },
    { algorithm: "mosaic-tiles", seed: 777, params: { cols: 28, rows: 28, skipRate: 0.08, accentRate: 0.12, palette: "aubade" } },
    { algorithm: "mosaic-tiles", seed: 500, params: { cols: 12, rows: 12, skipRate: 0.2, palette: "nocturne" } },
    { algorithm: "mosaic-tiles", seed: 8888, params: { cols: 32, rows: 20, skipRate: 0.1, palette: "rhapsody" } },
    { algorithm: "wave-lines", seed: 42, params: {} },
    { algorithm: "wave-lines", seed: 2026, params: { rows: 40, waves: 5, amplitude: 22, thickness: 5, palette: "rhapsody" } },
    { algorithm: "wave-lines", seed: 314, params: { rows: 14, waves: 2, amplitude: 34, thickness: 6, palette: "dorian" } },
    { algorithm: "wave-lines", seed: 99, params: { rows: 28, waves: 4, amplitude: 12, thickness: 2, palette: "reverie" } },
    { algorithm: "voronoi-shards", seed: 42, params: {} },
    { algorithm: "voronoi-shards", seed: 555, params: { sites: 90, accentRate: 0.1, palette: "rhapsody" } },
    { algorithm: "voronoi-shards", seed: 314, params: { sites: 20, palette: "reverie" } },
    { algorithm: "voronoi-shards", seed: 618, params: { sites: 60, palette: "nocturne" } },
    { algorithm: "bezier-ribbons", seed: 42, params: {} },
    { algorithm: "bezier-ribbons", seed: 808, params: { ribbons: 60, curveRate: 0.8, accentRate: 0.15, palette: "aubade" } },
    { algorithm: "bezier-ribbons", seed: 271, params: { ribbons: 18, curveRate: 0.3, palette: "nocturne" } },
    { algorithm: "bezier-ribbons", seed: 1618, params: { ribbons: 36, curveRate: 0.55, palette: "rhapsody" } },
    // 动画示范（时序扩展首个作品）：轨道花瓣，4 秒循环
    { algorithm: "orbit-petals", seed: 42, params: {}, animation: { fps: 30, frames: 120 } },
    { algorithm: "orbit-petals", seed: 2026, params: { petals: 16, layers: 4, swirl: 2, breatheAmp: 0.1, palette: "nocturne" }, animation: { fps: 30, frames: 90 } },
    { algorithm: "orbit-petals", seed: 7, params: { petals: 6, layers: 2, swirl: 0, breatheAmp: 0.15, palette: "rhapsody" }, animation: { fps: 24, frames: 96 } },
    { algorithm: "orbit-petals", seed: 1618, params: { petals: 20, layers: 3, swirl: 3, palette: "reverie" }, animation: { fps: 30, frames: 150 } },
  ];
  return specs.map((spec) => {
    const { animation, ...rest } = spec;
    return buildPackage({ ...rest, render: { target: "svg", width: 800, height: 800 }, animation });
  });
}

// 1. 打包浏览器运行时（gl 为 Node 原生包，标记 external；浏览器分支不会走到）
const bundle = await esbuild.build({
  entryPoints: [join(ROOT, "src/browser-entry.js")],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2018",
  external: ["gl"],
  minify: true,
  write: false,
});
const js = bundle.outputFiles[0].text;

// 2. 作品包内联
const packages = curatedPackages();
const packagesJSON = JSON.stringify(packages);

// 3. 组装单文件画廊（深色展示底是画廊的常规设计，与作品深色背景一致）
const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>genart 画廊 · 可复现的生成艺术</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; background: #0b0e12; color: #d8dee6;
    font-family: "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  }
  header { padding: 28px 32px 8px; }
  h1 { margin: 0; font-size: 22px; letter-spacing: 1px; }
  header p { margin: 6px 0 0; color: #8a93a0; font-size: 13px; }
  .gallery-grid {
    display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 18px; padding: 24px 32px 48px;
  }
  .gallery-card {
    all: unset; cursor: pointer; display: block; border-radius: 10px;
    overflow: hidden; background: #12161c; border: 1px solid #1f2630;
    transition: transform .15s ease, border-color .15s ease;
  }
  .gallery-card:hover { transform: translateY(-3px); border-color: #3d4a5c; }
  .gallery-card canvas { display: block; width: 100%; height: auto; }
  .gallery-label {
    display: block; padding: 9px 12px; font-size: 12px; color: #8a93a0;
  }
  .detail-overlay {
    position: fixed; inset: 0; background: rgba(5, 7, 10, .82);
    display: flex; align-items: center; justify-content: center; z-index: 10;
  }
  .detail-panel {
    background: #12161c; border: 1px solid #2a3341; border-radius: 14px;
    padding: 20px; max-width: 720px; width: min(92vw, 720px);
  }
  .detail-panel canvas { display: block; width: 100%; height: auto; border-radius: 8px; }
  .detail-meta { color: #8a93a0; font-size: 13px; margin: 12px 0; line-height: 1.7; }
  .detail-meta code { color: #5aa9e6; }
  .detail-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .detail-actions button {
    all: unset; cursor: pointer; padding: 8px 14px; border-radius: 8px;
    background: #1c242f; border: 1px solid #2f3a48; font-size: 13px; color: #d8dee6;
  }
  .detail-actions button:hover { background: #26313f; }
  footer { padding: 0 32px 40px; color: #5d6673; font-size: 12px; }
</style>
</head>
<body>
<header>
  <h1>genart 画廊</h1>
  <p>作品是配方卡（.art.json），不是像素——同一张画在任何渲染器上复现。点击作品查看大图、重摇种子或导出。</p>
</header>
<div id="app"></div>
<footer>genart/1 · 本页无外部请求，所有作品在打开时由确定性算法即时渲染 · genart-runtime</footer>
<script>
window.__GENART_PACKAGES__ = ${packagesJSON};
</script>
<script>
${js}
</script>
<script>
(function () {
  var app = document.getElementById("app");
  var api = window.__GENART__;
  api.initGallery(app, window.__GENART_PACKAGES__);
})();
</script>
</body>
</html>
`;

// browser-entry iife 需要挂 window：在 bundle 尾部补挂载（minify 后仍可读结构不可靠，
// 所以用独立 <script> 之前先把全局挂上——esbuild iife 默认不导出，这里手写在源码里）
// 见 src/browser-entry.js 末尾的 window.__GENART__ 挂载。

writeFileSync(join(DIST, "gallery.html"), html);

const sizeKB = Math.round(html.length / 1024);
console.log(`构建完成: dist/gallery.html (${sizeKB} KB)`);
console.log(`内嵌作品包: ${packages.length} 个`);
console.log(`运行时 bundle: ${Math.round(js.length / 1024)} KB (minified)`);
