/**
 * A3+/PWA 构建：生成多文件 PWA 分发版 dist/pwa/。
 *
 * 设计取舍（用户选 c）：单文件 gallery.html 保持"双击即用"不变；本脚本另出一份
 * 多文件版，换取真正的 PWA 能力——可安装、Service Worker 离线缓存、应用图标。
 *
 * 产物：
 *   dist/pwa/index.html            画廊 + 实验室（参数调节面板）
 *   dist/pwa/runtime.js            浏览器运行时 bundle（minified，外链）
 *   dist/pwa/manifest.webmanifest  安装清单
 *   dist/pwa/sw.js                 Service Worker（预缓存全部壳资源，cache-first）
 *   dist/pwa/icons/icon-192.png / icon-512.png（用 radial-petals 作品生成）
 *
 * 核验（内置，双向）：
 *   ① 引用的都存在：index.html 的 src/href、manifest 的 icons、sw.js 的预缓存列表
 *     全部指向 dist/pwa 内真实文件；
 *   ② 存在的都被引用：dist/pwa 递归清单中每个文件都被上述引用覆盖（防漏发资源）。
 *
 * 运行：node tools/build-pwa.mjs
 */
import { mkdirSync, writeFileSync, readdirSync, statSync, existsSync, readFileSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { Resvg } from "@resvg/resvg-js";

import { canonicalJSON } from "../src/package.js";
import { renderSVG } from "../src/renderers/svg.js";
import { renderFrame } from "../src/animation.js";
import { ALGORITHM_IDS, getAlgorithm } from "../src/algorithms/index.js";
import { PALETTES } from "../src/palette.js";
import { curatedPackages } from "./curated-works.mjs";
import { pwaCacheName } from "./pwa-cache-name.mjs";
import { escapeInlineJSON } from "./inline-json.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PWA = join(ROOT, "dist", "pwa");
const ICONS = join(PWA, "icons");
mkdirSync(ICONS, { recursive: true });

// 1. 打包浏览器运行时（与单文件画廊同一入口与参数）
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
// dist/pwa/runtime.js 与 index.html 在仓库里按 CRLF 存储；构建时直接写 CRLF，
// 这样缓存名哈希的是最终落盘/分发的字节，避免"哈希 LF、服务 CRLF"的不一致。
const writeCrlf = (file, text) => writeFileSync(file, text.replace(/\r\n/g, "\n").replace(/\n/g, "\r\n"));
writeCrlf(join(PWA, "runtime.js"), js);

// 2. 作品包（与画廊同一份清单）
const packages = curatedPackages();
// 内联转义：骨架 id 等自由文本含 "</script>" 会截断脚本；U+2028/2029 会破坏 es2018
// 字符串字面量。两处分发统一走 inline-json.mjs。
const packagesJSON = escapeInlineJSON(packages);

// 3. 应用图标：radial-petals 种子 42（dorian）渲染成 PNG
{
  const iconPack = curatedPackages()[0]; // radial-petals seed 42 dorian
  const ir = renderFrame(iconPack, 0);
  const svg = renderSVG(ir, iconPack.render);
  for (const size of [192, 512]) {
    const resvg = new Resvg(svg, { fitTo: { mode: "width", value: size } });
    writeFileSync(join(ICONS, `icon-${size}.png`), resvg.render().asPng());
  }
}

// 4. manifest
const manifest = {
  name: "genart 画廊 · 可复现的生成艺术",
  short_name: "genart",
  description: "作品是配方卡（.art.json），不是像素——同一张画在任何渲染器上复现。",
  start_url: "./index.html",
  scope: "./",
  display: "standalone",
  background_color: "#0b0e12",
  theme_color: "#0b0e12",
  icons: [
    { src: "icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
  ],
};
writeFileSync(join(PWA, "manifest.webmanifest"), JSON.stringify(manifest, null, 2));

// 5. index.html（画廊 + 实验室参数面板；结构复用单文件画廊样式）
// 实验室只能提供 palette/seed：凡 validateParams 在不给额外参数时会抛的算法（skeleton-
// flat/combo 需要骨架数据）都不能进下拉，否则选中/重摇必然只得到参数错误。
const LAB_ALGORITHM_IDS = ALGORITHM_IDS.filter((id) => {
  try {
    getAlgorithm(id).validateParams({ palette: "dorian" });
    return true;
  } catch {
    return false;
  }
});
const algoOptions = LAB_ALGORITHM_IDS.map((id) => {
  const names = {
    "radial-petals": "放射花瓣",
    "flow-field": "流场",
    "packed-circles": "圆填充",
    "mosaic-tiles": "马赛克拼贴",
    "wave-lines": "波纹线",
    "voronoi-shards": "泰森碎片",
    "bezier-ribbons": "月牙彩带",
    "orbit-petals": "轨道花瓣（动画）",
  };
  return `<option value="${id}">${names[id] ?? id}</option>`;
}).join("\n        ");
const paletteOptions = Object.keys(PALETTES)
  .map((name) => `<option value="${name}">${name}</option>`)
  .join("\n        ");

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>genart 画廊 · 可复现的生成艺术</title>
<link rel="manifest" href="manifest.webmanifest">
<meta name="theme-color" content="#0b0e12">
<link rel="icon" href="icons/icon-192.png">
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
  .gallery-label { display: block; padding: 9px 12px; font-size: 12px; color: #8a93a0; }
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
  .detail-actions button, .lab button {
    all: unset; cursor: pointer; padding: 8px 14px; border-radius: 8px;
    background: #1c242f; border: 1px solid #2f3a48; font-size: 13px; color: #d8dee6;
  }
  .detail-actions button:hover, .lab button:hover { background: #26313f; }
  .lab {
    margin: 0 32px 56px; padding: 18px 20px; border-radius: 12px;
    background: #12161c; border: 1px solid #1f2630;
  }
  .lab h2 { margin: 0 0 6px; font-size: 16px; }
  .lab p.hint { margin: 0 0 14px; color: #8a93a0; font-size: 12px; }
  .lab-row { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-bottom: 12px; }
  .lab-row label { font-size: 13px; color: #8a93a0; }
  .lab-row select, .lab-row input {
    background: #0b0e12; color: #d8dee6; border: 1px solid #2f3a48;
    border-radius: 6px; padding: 6px 10px; font-size: 13px;
  }
  .lab-canvas { width: 320px; max-width: 100%; border-radius: 8px; border: 1px solid #1f2630; }
  .lab-status { color: #8a93a0; font-size: 12px; margin-top: 10px; min-height: 1.4em; }
  .lab-status code { color: #5aa9e6; }
  footer { padding: 0 32px 40px; color: #5d6673; font-size: 12px; }
</style>
</head>
<body>
<header>
  <h1>genart 画廊（PWA 版）</h1>
  <p>作品是配方卡（.art.json），不是像素——同一张画在任何渲染器上复现。可安装、离线可用；下方「实验室」可现场调参生成自己的作品。</p>
</header>
<div id="app"></div>

<section class="lab" id="lab">
  <h2>实验室 · 调出自己的作品</h2>
  <p class="hint">选算法、调色板与种子 → 渲染预览 → 导出 .art.json / PNG / SVG。渲染完全确定性：同样的输入永远得到同一张画与同一个指纹。</p>
  <div class="lab-row">
    <label>算法 <select id="lab-algo">${algoOptions}
        </select></label>
    <label>调色板 <select id="lab-palette">${paletteOptions}
        </select></label>
    <label>种子 <input id="lab-seed" type="number" min="0" value="42" style="width:110px"></label>
    <label id="lab-anim-row" style="display:none"><input id="lab-anim" type="checkbox" checked> 动画（30fps · 120帧循环）</label>
    <button id="lab-render">🎨 渲染</button>
    <button id="lab-reroll">🎲 随机种子</button>
  </div>
  <div class="lab-row">
    <canvas id="lab-canvas" class="lab-canvas" width="800" height="800"></canvas>
    <div>
      <button id="lab-export-json">下载 .art.json</button>
      <button id="lab-export-png">导出 PNG</button>
      <button id="lab-export-svg">导出 SVG</button>
    </div>
  </div>
  <div class="lab-status" id="lab-status"></div>
</section>

<footer>genart/1 · PWA 版（Service Worker 离线缓存）· 需通过 http(s) 托管访问 SW 才生效，双击本地文件打开时页面仍可正常使用 · genart-runtime</footer>
<script>
window.__GENART_PACKAGES__ = ${packagesJSON};
</script>
<script src="runtime.js"></script>
<script>
(function () {
  var api = window.__GENART__;
  api.initGallery(document.getElementById("app"), window.__GENART_PACKAGES__);

  // —— 实验室参数面板 ——
  var algoSel = document.getElementById("lab-algo");
  var paletteSel = document.getElementById("lab-palette");
  var seedInput = document.getElementById("lab-seed");
  var animRow = document.getElementById("lab-anim-row");
  var animChk = document.getElementById("lab-anim");
  var canvas = document.getElementById("lab-canvas");
  var status = document.getElementById("lab-status");
  var current = null;

  function syncAnimRow() {
    animRow.style.display = algoSel.value === "orbit-petals" ? "" : "none";
  }
  algoSel.addEventListener("change", syncAnimRow);
  syncAnimRow();

  function buildLabPack() {
    var seed = Math.max(0, Math.floor(Number(seedInput.value) || 0));
    var opts = {
      algorithm: algoSel.value,
      seed: seed,
      params: { palette: paletteSel.value },
      render: { target: "svg", width: 800, height: 800 },
    };
    if (algoSel.value === "orbit-petals" && animChk.checked) {
      opts.animation = { fps: 30, frames: 120 };
    }
    return api.buildPackage(opts);
  }

  function renderLab() {
    try {
      current = buildLabPack();
    } catch (e) {
      status.textContent = "参数非法: " + e.message;
      return;
    }
    api.renderToCanvas(canvas, current, 0);
    status.innerHTML = "指纹 <code>" + current.fingerprint.slice(7, 19) + "…</code> · "
      + current.algorithm.id + " · seed " + current.seed + " · " + current.params.palette
      + (current.animation ? " · " + current.animation.frames + "帧@" + current.animation.fps + "fps" : "");
  }

  document.getElementById("lab-render").addEventListener("click", renderLab);
  document.getElementById("lab-reroll").addEventListener("click", function () {
    seedInput.value = Math.floor(Math.random() * 100000);
    renderLab();
  });
  document.getElementById("lab-export-json").addEventListener("click", function () {
    if (current) api.exportArtJSON(current);
  });
  document.getElementById("lab-export-png").addEventListener("click", function () {
    if (current) api.exportPNG(canvas, current);
  });
  document.getElementById("lab-export-svg").addEventListener("click", function () {
    if (current) api.exportSVG(current);
  });
  renderLab();

  // —— Service Worker：仅 http(s) 下注册（file:// 无 SW）——
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    navigator.serviceWorker.register("sw.js").catch(function (e) {
      console.warn("SW 注册失败（页面仍可用）:", e);
    });
  }
})();
</script>
</body>
</html>
`;
writeCrlf(join(PWA, "index.html"), html);

// 6. sw.js（cache-first，预缓存全部壳资源；资产变化时 activate 清旧缓存）
// 缓存名由预缓存资产内容派生：sw.js 字节随资产变化，浏览器才会触发 install 更新缓存。
const CACHE_NAME = pwaCacheName([
  { path: "index.html", bytes: readFileSync(join(PWA, "index.html")) },
  { path: "runtime.js", bytes: readFileSync(join(PWA, "runtime.js")) },
  { path: "manifest.webmanifest", bytes: readFileSync(join(PWA, "manifest.webmanifest")) },
  { path: "icons/icon-192.png", bytes: readFileSync(join(ICONS, "icon-192.png")) },
  { path: "icons/icon-512.png", bytes: readFileSync(join(ICONS, "icon-512.png")) },
]);
const PRECACHE = [
  "./",
  "./index.html",
  "./runtime.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];
const sw = `/* genart PWA Service Worker（${CACHE_NAME}）
 * 预缓存应用壳，cache-first：离线打开即完整画廊。
 * 作品渲染全在本地确定性完成，无任何网络请求依赖。 */
var CACHE = "${CACHE_NAME}";
var PRECACHE = ${JSON.stringify(PRECACHE)};
var CACHE_PREFIX = "genart-pwa-";

self.addEventListener("install", function (e) {
  // 单个资源失败不应让整个 SW 永远装不上（allSettled + 警告）；装载后立刻接管。
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.allSettled(PRECACHE.map(function (u) { return c.add(u); }));
  }).then(function (results) {
    var failed = results.filter(function (r) { return r.status === "rejected"; }).length;
    if (failed) console.warn("precache 部分失败:", failed + "/" + PRECACHE.length);
    return self.skipWaiting();
  }));
});

self.addEventListener("activate", function (e) {
  // 只清理本应用命名空间的旧缓存：同源下别的应用缓存不能被误删。
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE && k.indexOf(CACHE_PREFIX) === 0; }).map(function (k) {
      return caches.delete(k);
    }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(
    caches.match(e.request).then(function (hit) {
      if (hit) return hit;
      return fetch(e.request).then(function (resp) {
        if (resp.ok) {
          var copy = resp.clone();
          // 写缓存失败（配额/不可缓存响应）不能变成未处理的 rejection。
          caches.open(CACHE).then(function (c) { return c.put(e.request, copy); }).catch(function () {});
        }
        return resp;
      });
    })
  );
});
`;
writeFileSync(join(PWA, "sw.js"), sw);

// 7. 双向核验（见文件头注释）
function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p));
    else out.push(p);
  }
  return out;
}
const files = listFiles(PWA);
const rel = (p) => relative(PWA, p).replaceAll("\\", "/");
const existsInPwa = (ref) => {
  const clean = ref.replace(/^\.\//, "").split("?")[0];
  const target = clean === "" ? "index.html" : clean;
  return existsSync(join(PWA, target));
};

const referenced = new Set();
const refs = [];
{
  // index.html 的 src/href
  for (const m of html.matchAll(/(?:src|href)="([^"#][^"]*)"/g)) refs.push({ from: "index.html", ref: m[1] });
  // index.html 的 SW 注册（sw.js 不经 src/href 引用，SW 也不预缓存自己）
  for (const m of html.matchAll(/serviceWorker\.register\("([^"]+)"\)/g)) refs.push({ from: "index.html", ref: m[1] });
  // manifest 的 icons
  for (const icon of manifest.icons) refs.push({ from: "manifest", ref: icon.src });
  // sw.js 的预缓存列表
  for (const p of PRECACHE) refs.push({ from: "sw.js", ref: p });
}
const missing = [];
for (const { from, ref } of refs) {
  if (!existsInPwa(ref)) missing.push(`${from} → ${ref}`);
  else referenced.add(ref.replace(/^\.\//, "").split("?")[0] || "index.html");
}
if (missing.length > 0) {
  console.error("✗ 引用了不存在的文件:", missing);
  process.exit(1);
}
const unreferenced = files.map(rel).filter((f) => !referenced.has(f) && !referenced.has("./" + f));
if (unreferenced.length > 0) {
  console.error("✗ dist/pwa 存在未被引用的文件（会漏出分发包）:", unreferenced);
  process.exit(1);
}

console.log(`PWA 构建完成: dist/pwa/`);
console.log(`  index.html ${Math.round(html.length / 1024)} KB（含 ${packages.length} 作品包 + 实验室面板）`);
console.log(`  runtime.js ${Math.round(js.length / 1024)} KB (minified)`);
console.log(`  sw.js 预缓存 ${PRECACHE.length} 项 · 图标 192/512 已生成`);
console.log(`  双向核验: ${refs.length} 处引用 ↔ ${files.length} 个文件，全部闭合`);
