/**
 * 浏览器运行时入口 —— 画廊单文件页（tools/build-gallery.mjs）的打包入口。
 *
 * 核心函数（rerollPack / renderToCanvas / renderToSVG / verifyPackFingerprint）
 * 不触碰 DOM，Node 测试可直接 import 调用；DOM 装配集中在 initGallery()。
 */
import { buildPackage, canonicalJSON, verifyPackage } from "./package.js";
import { renderFrame } from "./animation.js";
import { getAlgorithm } from "./algorithms/index.js";
import { validateIR } from "./ir.js";
import { renderSVG } from "./renderers/svg.js";
import { renderCanvas } from "./renderers/canvas.js";

/**
 * 重摇种子：保持算法/参数/动画声明，换一个 seed 并重签指纹。
 * @param {object} pack 原作品包
 * @param {number} seed 新种子（非负整数）
 * @returns {object} 新作品包（指纹重算）
 */
export function rerollPack(pack, seed) {
  const fresh = buildPackage({
    algorithm: pack.algorithm.id,
    seed,
    params: pack.params,
    // 重摇只换 seed：render.target 是作品包声明的一部分（进指纹），不能被静默改写成 svg，
    // 否则 canvas/webgl 包重摇后导出的 .art.json 与原始声明不一致。
    render: { target: pack.render.target, width: pack.render.width, height: pack.render.height },
    animation: pack.animation,
  });
  return fresh;
}

/** 由作品包生成 IR（校验通过后才进渲染器）。动画包按相位 t 采样，静态包忽略 t。 */
export function packToIR(pack, t = 0) {
  const ir = renderFrame(pack, t);
  return ir;
}

/**
 * 渲染到指定 canvas 2D 上下文（按目标尺寸等比缩放 IR 坐标系）。
 * @param {HTMLCanvasElement} canvas
 * @param {object} pack
 * @param {number} [t=0] 循环相位（仅动画包生效）
 */
export function renderToCanvas(canvas, pack, t = 0) {
  const ir = packToIR(pack, t);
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

/**
 * 导出文件名主干：id 只保证可读、不保证唯一（id = 算法 + seed，不含参数），
 * curated 里 skeleton-flat seed 42 就有 9 件不同作品同 id，直接用 id 作文件名会互相
 * 覆盖。拼上指纹前 8 位既保持可读又能区分。
 */
export function exportFileBase(pack) {
  const id = String(pack.id ?? "art").replace(/[:]/g, "-");
  const fp = String(pack.fingerprint ?? "").replace(/^sha256:/, "").slice(0, 8);
  return fp ? `${id}-${fp}` : id;
}

/** 导出 .art.json（配方卡）。 */
export function exportArtJSON(pack) {
  downloadFile(`${exportFileBase(pack)}.art.json`, new Blob([canonicalJSON(pack)], { type: "application/json" }));
}

/** 导出 SVG。 */
export function exportSVG(pack) {
  downloadFile(`${exportFileBase(pack)}.svg`, new Blob([renderToSVG(pack)], { type: "image/svg+xml" }));
}

/** 导出 PNG（当前 canvas 快照）。 */
export function exportPNG(canvas, pack) {
  canvas.toBlob((blob) => {
    if (blob) downloadFile(`${exportFileBase(pack)}.png`, blob);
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
    buildPackage,
  };
}

/* ============================================================
 * 画廊 DOM 装配（浏览器专用；Node 测试不会走到这里）
 * ============================================================ */

/**
 * 渲染兜底：画廊是单文件分发，作品包内联在 HTML 里（可分享、可被手工修改）。
 * 单个包渲染失败不能拖垮整页——捕获后记录错误并返回失败标记，调用方继续渲染其余卡片。
 */
export function renderSafely(render, label, onError = console.error) {
  try {
    return { ok: true, value: render() };
  } catch (e) {
    onError(`[genart] ${label} 渲染失败:`, e);
    return { ok: false, error: e };
  }
}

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
    c.label.textContent = labelOf(c.item.pack);
    renderSafely(() => renderToCanvas(c.canvas, c.item.pack), `卡片 ${c.item.pack.id}`);
  }
  cards.forEach(drawCard);

  function labelOf(pack) {
    const names = {
      "radial-petals": "放射花瓣",
      "flow-field": "流场",
      "packed-circles": "圆填充",
      "mosaic-tiles": "马赛克拼贴",
      "wave-lines": "波纹线",
      "voronoi-shards": "泰森碎片",
      "bezier-ribbons": "月牙彩带",
      "orbit-petals": "轨道花瓣",
      // 骨架算法同样有 curated 作品（15 件）；缺表项会回退成英文 id，与其余卡片不一致。
      "skeleton-flat": "骨架扁平插画",
      "skeleton-combo": "骨架多主体插画",
    };
    const anim = pack.animation ? ` · ${pack.animation.frames}帧@${pack.animation.fps}fps` : "";
    return `${names[pack.algorithm.id] ?? pack.algorithm.id} · seed ${pack.seed} · ${pack.params.palette}${anim}`;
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

    const draw = (t = 0) => {
      const shortFp = item.pack.fingerprint.slice(7, 19);
      meta.innerHTML = `<b>${labelOf(item.pack)}</b><br>指纹 <code>${shortFp}…</code> · ${item.pack.render.width}×${item.pack.render.height} · genart/1`;
      renderSafely(() => renderToCanvas(canvas, item.pack, t), `详情 ${item.pack.id}`);
    };

    // 动画包：播放循环（requestAnimationFrame 按 fps 步进帧索引）
    let rafId = null;
    let playing = false;
    let frameIdx = 0;
    let lastTs = null;
    let accMs = 0;
    const FRAME_MS = item.pack.animation ? 1000 / item.pack.animation.fps : 0;
    const tick = (ts) => {
      if (lastTs !== null) accMs += ts - lastTs;
      lastTs = ts;
      if (accMs >= FRAME_MS) {
        accMs %= FRAME_MS;
        frameIdx = (frameIdx + 1) % item.pack.animation.frames;
        draw(frameIdx / item.pack.animation.frames);
      }
      rafId = requestAnimationFrame(tick);
    };
    const startPlay = () => {
      if (playing || !item.pack.animation) return;
      playing = true;
      lastTs = null;
      rafId = requestAnimationFrame(tick);
      playBtn.textContent = "⏸ 暂停";
    };
    const stopPlay = () => {
      playing = false;
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
      if (playBtn) playBtn.textContent = "▶ 播放";
    };
    draw(0);

    const mkBtn = (text, fn) => {
      const b = document.createElement("button");
      b.textContent = text;
      b.addEventListener("click", fn);
      btnRow.appendChild(b);
      return b;
    };
    let playBtn = null;
    if (item.pack.animation) {
      playBtn = mkBtn("⏸ 暂停", () => (playing ? stopPlay() : startPlay()));
      startPlay();
    }
    mkBtn("🎲 重摇种子", () => {
      const wasPlaying = playing;
      stopPlay();
      item.pack = rerollPack(item.pack, Math.floor(Math.random() * 100000));
      frameIdx = 0;
      drawCard(cards.find((c) => c.item === item));
      draw(0);
      if (wasPlaying) startPlay();
    });
    mkBtn("导出 SVG", () => exportSVG(item.pack));
    mkBtn("导出 PNG", () => exportPNG(canvas, item.pack));
    mkBtn("下载 .art.json", () => exportArtJSON(item.pack));
    mkBtn("关闭", () => {
      stopPlay();
      overlay.remove();
    });

    overlay.appendChild(panel);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) {
        stopPlay();
        overlay.remove();
      }
    });
    rootEl.appendChild(overlay);
  }

  return { state, cards };
}
