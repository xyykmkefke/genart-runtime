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
import { curatedPackages } from "./curated-works.mjs";
import { escapeInlineJSON } from "./inline-json.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
mkdirSync(DIST, { recursive: true });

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

// 2. 作品包内联（转义 "<" 防止 </script> 截断；同时转义 U+2028/U+2029，见 inline-json.mjs）
const packages = curatedPackages();
const packagesJSON = escapeInlineJSON(packages);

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

// dist/gallery.html 在仓库里按 CRLF 存储；直接写 CRLF，重建才不会有整文件行尾伪 diff。
writeFileSync(join(DIST, "gallery.html"), html.replace(/\r\n/g, "\n").replace(/\n/g, "\r\n"));

const sizeKB = Math.round(html.length / 1024);
console.log(`构建完成: dist/gallery.html (${sizeKB} KB)`);
console.log(`内嵌作品包: ${packages.length} 个`);
console.log(`运行时 bundle: ${Math.round(js.length / 1024)} KB (minified)`);
