/**
 * Canvas 渲染后端：IR → Canvas 2D 调用。
 *
 * 不直接 import @napi-rs/canvas —— 这里只面向 "任何实现 Canvas2D 接口的 ctx" 编程，
 * Node（@napi-rs/canvas）与浏览器原生 canvas 共用同一份渲染逻辑。
 */

/** 把一份 IR 画到给定的 Canvas2D context 上。 */
export function renderCanvas(ir, ctx, { width, height }) {
  ctx.clearRect(0, 0, width, height);
  for (const inst of ir) {
    ctx.save();
    ctx.globalAlpha = inst.opacity === undefined ? 1 : inst.opacity;
    ctx.fillStyle = inst.fill;
    if (inst.op === "circle") {
      ctx.beginPath();
      ctx.arc(inst.cx, inst.cy, inst.r, 0, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
    } else if (inst.op === "polygon") {
      ctx.beginPath();
      ctx.moveTo(inst.points[0].x, inst.points[0].y);
      for (let i = 1; i < inst.points.length; i++) {
        ctx.lineTo(inst.points[i].x, inst.points[i].y);
      }
      ctx.closePath();
      ctx.fill();
    } else if (inst.op === "path") {
      ctx.beginPath();
      for (const s of inst.segments) {
        if (s.c === "M") ctx.moveTo(s.x, s.y);
        else if (s.c === "L") ctx.lineTo(s.x, s.y);
        else if (s.c === "Q") ctx.quadraticCurveTo(s.cx, s.cy, s.x, s.y);
        else throw new Error(`Canvas 渲染器不支持的 segment: ${s.c}`);
      }
      if (inst.closed) ctx.closePath();
      ctx.fill();
    } else {
      throw new Error(`Canvas 渲染器不支持的 op: ${inst.op}`);
    }
    ctx.restore();
  }
}
