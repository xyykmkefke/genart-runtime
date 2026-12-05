/**
 * Canvas 渲染后端：IR → Canvas 2D 调用。
 *
 * 不直接 import @napi-rs/canvas —— 这里只面向 "任何实现 Canvas2D 接口的 ctx" 编程，
 * Node（@napi-rs/canvas）与浏览器原生 canvas 共用同一份渲染逻辑。
 */

/**
 * 为「元素级 opacity + fill 与 stroke 同时存在」准备离屏画布。
 *
 * SVG 的 opacity 是整组合成后再透明；Canvas 的 globalAlpha 却会分别作用到 fill、stroke
 * 两遍涂色上，重叠区被混合两次，违反 spec §6.2「元素内不重复混色」。实测该组合在
 * fill/stroke 重叠处 SVG vs Canvas 差异 9.3%（G4 阈值 1%）。修法是把元素先以全不透明
 * 画到离屏画布，再整体以 opacity 合成一次。
 *
 * 取不到离屏画布时返回 null，调用方回退到逐遍 globalAlpha（旧行为）。
 */
function makeScratchCanvas(ctx, width, height) {
  if (typeof document !== "undefined" && typeof document.createElement === "function") {
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    return c;
  }
  if (typeof OffscreenCanvas === "function") {
    return new OffscreenCanvas(width, height);
  }
  const Ctor = ctx.canvas && ctx.canvas.constructor;
  if (typeof Ctor === "function") {
    try {
      return new Ctor(width, height);
    } catch {
      // 有些实现不允许直接构造（如浏览器主线程的 HTMLCanvasElement），交给调用方回退。
    }
  }
  return null;
}

/** 把一份 IR 画到给定的 Canvas2D context 上。 */
export function renderCanvas(ir, ctx, render = {}) {
  // 渲染器是公开 API：ctx/render 漏传或 render 传 null 时旧实现抛 destructure 或
  // ctx.clearRect 的 TypeError。
  if (!ctx || typeof ctx.clearRect !== "function") {
    throw new Error("renderCanvas: ctx 必须是 Canvas2D 上下文");
  }
  if (!render || typeof render !== "object" || Array.isArray(render)) {
    throw new Error(`renderCanvas: render 必须是 {width,height} 对象，收到 ${JSON.stringify(render)}`);
  }
  const { width, height } = render;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`renderCanvas: width/height 必须是正数，收到 ${JSON.stringify({ width, height })}`);
  }
  ctx.clearRect(0, 0, width, height);
  // 渲染器是公开 API：非数组 IR / 数组里混入 null 旧实现抛裸 TypeError，与 SVG/WebGL 同口径。
  if (!Array.isArray(ir)) {
    throw new Error(`renderCanvas: ir 必须是指令数组，收到 ${JSON.stringify(ir)}`);
  }
  // 整个 IR 共用一块离屏画布，仅在出现 fill+stroke+opacity 时惰性创建；false = 已尝试且失败。
  let scratch = null;
  let scratchCtx = null;
  for (const inst of ir) {
    if (!inst || typeof inst !== "object") {
      throw new Error(`renderCanvas: 指令必须是对象，收到 ${JSON.stringify(inst)}`);
    }
    const groupOpacity =
      inst.opacity !== undefined &&
      inst.opacity < 1 &&
      inst.fill !== undefined &&
      inst.stroke !== undefined &&
      typeof ctx.drawImage === "function";
    if (groupOpacity) {
      if (scratch === null) {
        scratch = makeScratchCanvas(ctx, width, height) || false;
        if (scratch) scratchCtx = scratch.getContext("2d");
      }
      if (scratchCtx) {
        scratchCtx.clearRect(0, 0, width, height);
        drawInst(scratchCtx, inst);
        ctx.save();
        ctx.globalAlpha = inst.opacity;
        ctx.drawImage(scratch, 0, 0);
        ctx.restore();
        continue;
      }
    }
    ctx.save();
    ctx.globalAlpha = inst.opacity === undefined ? 1 : inst.opacity;
    drawInst(ctx, inst);
    ctx.restore();
  }
}

/** 描出单个指令的路径并上色（不处理透明度，透明度由调用方按组语义施加）。 */
function drawInst(ctx, inst) {
  if (inst.op === "circle") {
    ctx.beginPath();
    ctx.arc(inst.cx, inst.cy, inst.r, 0, Math.PI * 2);
    ctx.closePath();
    applyPaint(ctx, inst);
  } else if (inst.op === "polygon") {
    ctx.beginPath();
    ctx.moveTo(inst.points[0].x, inst.points[0].y);
    for (let i = 1; i < inst.points.length; i++) {
      ctx.lineTo(inst.points[i].x, inst.points[i].y);
    }
    ctx.closePath();
    applyPaint(ctx, inst);
  } else if (inst.op === "path") {
    ctx.beginPath();
    for (const s of inst.segments) {
      if (s.c === "M") ctx.moveTo(s.x, s.y);
      else if (s.c === "L") ctx.lineTo(s.x, s.y);
      else if (s.c === "Q") ctx.quadraticCurveTo(s.cx, s.cy, s.x, s.y);
      else throw new Error(`Canvas 渲染器不支持的 segment: ${s.c}`);
    }
    if (inst.closed) ctx.closePath();
    applyPaint(ctx, inst);
  } else {
    throw new Error(`Canvas 渲染器不支持的 op: ${inst.op}`);
  }
}

/** fill/stroke 双模式上色（与 SVG paintAttrs 同语义）。 */
function applyPaint(ctx, inst) {
  if (inst.fill !== undefined) {
    ctx.fillStyle = inst.fill;
    ctx.fill();
  }
  if (inst.stroke !== undefined) {
    ctx.strokeStyle = inst.stroke;
    ctx.lineWidth = inst.stroke_width;
    ctx.lineCap = inst.linecap ?? "butt";
    ctx.lineJoin = inst.linejoin ?? "miter";
    // SVG 的 miterlimit 默认 4，Canvas 默认 10；不显式对齐时尖锐折返的 miter 尖峰
    // 会让同一 IR 在两渲染器上差异 3.76%（G4 阈值 1%）。
    ctx.miterLimit = 4;
    ctx.stroke();
  }
}
