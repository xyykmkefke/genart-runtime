/**
 * SVG 渲染后端：IR → SVG 字符串。
 * 纯字符串拼装，不依赖 DOM —— Node 与浏览器都能跑。
 */

function f(v) {
  // 与算法层 round4 对齐：最多 4 位小数，去掉尾零，保证序列化确定
  const s = Number(v).toFixed(4);
  return s.replace(/\.?0+$/, "");
}

function paintAttrs(inst) {
  let s = "";
  // 关键：SVG 的 fill 默认值是黑色。stroke-only 指令必须显式 fill="none"，
  // 否则 resvg 等严格 SVG 渲染器会把开放路径闭合成区域做黑色填充（Canvas 无此默认，
  // 两渲染器结果必然分叉）。实测教训：深色背景下该错误肉眼不可见，只有像素比对能撕出来。
  s += ` fill="${inst.fill ?? "none"}"`;
  if (inst.stroke !== undefined) {
    s += ` stroke="${inst.stroke}" stroke-width="${f(inst.stroke_width)}"`;
    if (inst.linecap !== undefined) s += ` stroke-linecap="${inst.linecap}"`;
    if (inst.linejoin !== undefined) s += ` stroke-linejoin="${inst.linejoin}"`;
  }
  if (inst.opacity !== undefined) s += ` opacity="${inst.opacity}"`;
  return s;
}

/** IR → SVG 字符串（width/height/viewBox 齐全，方便直接落盘或交给光栅化器）。 */
export function renderSVG(ir, render = {}) {
  // 渲染器是公开 API：尺寸漏传/为 0/options 传 null 时旧实现抛 destructure TypeError 或
  // 产出 width="0" 的非法 SVG。
  if (!render || typeof render !== "object" || Array.isArray(render)) {
    throw new Error(`renderSVG: render 必须是 {width,height} 对象，收到 ${JSON.stringify(render)}`);
  }
  const { width, height } = render;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`renderSVG: width/height 必须是正数，收到 ${JSON.stringify({ width, height })}`);
  }
  // 渲染器是公开 API：非数组 IR / 数组里混入 null 旧实现抛 "ir is not iterable" /
  // "Cannot read properties of null"，与 Canvas/WebGL 同口径报字段错误。
  if (!Array.isArray(ir)) {
    throw new Error(`renderSVG: ir 必须是指令数组，收到 ${JSON.stringify(ir)}`);
  }
  const parts = [];
  for (const inst of ir) {
    if (!inst || typeof inst !== "object") {
      throw new Error(`renderSVG: 指令必须是对象，收到 ${JSON.stringify(inst)}`);
    }
    if (inst.op === "circle") {
      parts.push(
        `<circle cx="${f(inst.cx)}" cy="${f(inst.cy)}" r="${f(inst.r)}"${paintAttrs(inst)}/>`
      );
    } else if (inst.op === "polygon") {
      const pts = inst.points.map((p) => `${f(p.x)},${f(p.y)}`).join(" ");
      parts.push(`<polygon points="${pts}"${paintAttrs(inst)}/>`);
    } else if (inst.op === "path") {
      const d = inst.segments
        .map((s) => {
          if (s.c === "M") return `M ${f(s.x)} ${f(s.y)}`;
          if (s.c === "L") return `L ${f(s.x)} ${f(s.y)}`;
          if (s.c === "Q") return `Q ${f(s.cx)} ${f(s.cy)} ${f(s.x)} ${f(s.y)}`;
          throw new Error(`未知 segment ${s.c}`);
        })
        .join(" ") + (inst.closed ? " Z" : "");
      parts.push(`<path d="${d}"${paintAttrs(inst)}/>`);
    } else {
      throw new Error(`SVG 渲染器不支持的 op: ${inst.op}`);
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
    `viewBox="0 0 ${width} ${height}">\n` +
    parts.join("\n") +
    `\n</svg>\n`
  );
}
