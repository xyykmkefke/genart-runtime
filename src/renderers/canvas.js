/**
 * Canvas 渲染后端：IR → Canvas 2D 调用。
 *
 * 不直接 import @napi-rs/canvas —— 这里只面向 "任何实现 Canvas2D 接口的 ctx" 编程，
 * Node（@napi-rs/canvas）与浏览器原生 canvas 共用同一份渲染逻辑。
 */

/** 把一份 IR 画到给定的 Canvas2D context 上。 */
export function renderCanvas(ir, ctx, { width, height } = {}) {
  // 渲染器是公开 API：ctx/render 漏传时旧实现抛 destructure 或 ctx.clearRect 的 TypeError。
  if (!ctx || typeof ctx.clearRect !== "function") {
    throw new Error("renderCanvas: ctx 必须是 Canvas2D 上下文");
  }
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`renderCanvas: width/height 必须是正数，收到 ${JSON.stringify({ width, height })}`);
  }
  ctx.clearRect(0, 0, width, height);
  for (const inst of ir) {
    ctx.save();
    ctx.globalAlpha = inst.opacity === undefined ? 1 : inst.opacity;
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
    ctx.restore();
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
    ctx.stroke();
  }
}
