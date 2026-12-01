/**
 * 浏览器运行时入口 —— 画廊单文件页（tools/build-gallery.mjs）的打包入口。
 *
 * 核心函数（rerollPack / renderToCanvas / renderToSVG / verifyPackFingerprint）
 * 不触碰 DOM，Node 测试可直接 import 调用；DOM 装配集中在 initGallery()。
 */
import { buildPackage, canonicalJSON, verifyPackage } from "./package.js";
import { getAlgorithm } from "./algorithms/index.js";
import { validateIR } from "./ir.js";
import { renderSVG } from "./renderers/svg.js";
import { renderCanvas } from "./renderers/canvas.js";

/**
 * 重摇种子：保持算法与参数，换一个 seed 并重签指纹。
 * @param {object} pack 原作品包
 * @param {number} seed 新种子（非负整数）
 * @returns {object} 新作品包（指纹重算）
 */
export function rerollPack(pack, seed) {
  const fresh = buildPackage({
    algorithm: pack.algorithm.id,
    seed,
    params: pack.params,
    render: { target: "svg", width: pack.render.width, height: pack.render.height },
  });
  return fresh;
}

/** 由作品包生成 IR（校验通过后才进渲染器）。 */
export function packToIR(pack) {
  const ir = getAlgorithm(pack.algorithm.id).generate(pack, pack.render);
  validateIR(ir, pack.render);
  return ir;
}

/**
 * 渲染到指定 canvas 2D 上下文（按目标尺寸等比缩放 IR 坐标系）。
 * @param {HTMLCanvasElement} canvas
 * @param {object} pack
 */
export function renderToCanvas(canvas, pack) {
  const ir = packToIR(pack);
  const ctx = canvas.getContext("2d");
  const scale = canvas.width / pack.render.width;
  ctx.save();
  ctx.scale(scale, (canvas.height / pack.render.height));
  renderCanvas(ir, ctx, pack.render);
  ctx.restore();
  return ir;
}

/** 渲染为完整尺寸 SVG 字符串（导出/详情大图用）。 */
export function renderToSVG(pack) {
  return renderSVG(packToIR(pack), pack.render);
}

/** 校验包指纹（G2）。 */
export function verifyPackFingerprint(pack) {
  return verifyPackage(pack);
}

/** 下载辅助：触发浏览器保存文件。 */
export function downloadFile(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 导出 .art.json（配方卡）。 */
export function exportArtJSON(pack) {
  downloadFile(`${pack.id.replace(/[:]/g, "-")}.art.json`, new Blob([canonicalJSON(pack)], { type: "application/json" }));
}

/** 导出 SVG。 */
export function exportSVG(pack) {
  downloadFile(`${pack.id.replace(/[:]/g, "-")}.svg`, new Blob([renderToSVG(pack)], { type: "image/svg+xml" }));
}

/** 导出 PNG（当前 canvas 快照）。 */
export function exportPNG(canvas, pack) {
  canvas.toBlob((blob) => {
    if (blob) downloadFile(`${pack.id.replace(/[:]/g, "-")}.png`, blob);
  }, "image/png");
}

/* ============================================================
 * 浏览器打包挂载（esbuild iife 无导出；画廊页通过此全局访问运行时）
 * ============================================================ */
if (typeof window !== "undefined") {
  window.__GENART__ = {
    initGallery,
    rerollPack,
    renderToCanvas,
    renderToSVG,
    exportSVG,
    exportPNG,
    exportArtJSON,
    verifyPackFingerprint,
  };
}

/* ============================================================
 * 画廊 DOM 装配（浏览器专用；Node 测试不会走到这里）
 * ============================================================ */

export function initGallery(rootEl, packages) {
  const state = packages.map((p) => ({ pack: p }));
  const grid = document.createElement("div");
  grid.className = "gallery-grid";
  rootEl.appendChild(grid);
  const cards = state.map((item) => {
    const card = document.createElement("button");
    card.className = "gallery-card";
    const canvas = document.createElement("canvas");
    canvas.width = 300;
    canvas.height = 300;
    card.appendChild(canvas);
    const label = document.createElement("span");
    label.className = "gallery-label";
    card.appendChild(label);
    card.addEventListener("click", () => openDetail(item));
    grid.appendChild(card);
    return { card, canvas, label, item };
  });

  function drawCard(c) {
    renderToCanvas(c.canvas, c.item.pack);
    c.label.textContent = labelOf(c.item.pack);
  }
  cards.forEach(drawCard);

  function labelOf(pack) {
    const names = { "radial-petals": "放射花瓣", "flow-field": "流场", "packed-circles": "圆填充" };
    return `${names[pack.algorithm.id] ?? pack.algorithm.id} · seed ${pack.seed} · ${pack.params.palette}`;
  }

  function openDetail(item) {
    const overlay = document.createElement("div");
    overlay.className = "detail-overlay";
    const panel = document.createElement("div");
    panel.className = "detail-panel";
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 640;
    panel.appendChild(canvas);
    const meta = document.createElement("p");
    meta.className = "detail-meta";
    panel.appendChild(meta);
    const btnRow = document.createElement("div");
    btnRow.className = "detail-actions";
    panel.appendChild(btnRow);

    const draw = () => {
      renderToCanvas(canvas, item.pack);
      const shortFp = item.pack.fingerprint.slice(7, 19);
      meta.innerHTML = `<b>${labelOf(item.pack)}</b><br>指纹 <code>${shortFp}…</code> · ${item.pack.render.width}×${item.pack.render.height} · genart/1`;
    };
    draw();

    const mkBtn = (text, fn) => {
      const b = document.createElement("button");
      b.textContent = text;
      b.addEventListener("click", fn);
      btnRow.appendChild(b);
      return b;
    };
    mkBtn("🎲 重摇种子", () => {
      item.pack = rerollPack(item.pack, Math.floor(Math.random() * 100000));
      drawCard(cards.find((c) => c.item === item));
      draw();
    });
    mkBtn("导出 SVG", () => exportSVG(item.pack));
    mkBtn("导出 PNG", () => exportPNG(canvas, item.pack));
    mkBtn("下载 .art.json", () => exportArtJSON(item.pack));
    mkBtn("关闭", () => overlay.remove());

    overlay.appendChild(panel);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) overlay.remove();
    });
    rootEl.appendChild(overlay);
  }

  return { state, cards };
}
