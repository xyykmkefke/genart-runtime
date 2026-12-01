/**
 * SVG 渲染后端：IR → SVG 字符串。
 * 纯字符串拼装，不依赖 DOM —— Node 与浏览器都能跑。
 */

function f(v) {
  // 与算法层 round4 对齐：最多 4 位小数，去掉尾零，保证序列化确定
  const s = Number(v).toFixed(4);
  return s.replace(/\.?0+$/, "");
}

function fillAttrs(inst) {
  let s = `fill="${inst.fill}"`;
  if (inst.opacity !== undefined) s += ` fill-opacity="${inst.opacity}"`;
  return s;
}

/** IR → SVG 字符串（width/height/viewBox 齐全，方便直接落盘或交给光栅化器）。 */
export function renderSVG(ir, { width, height }) {
  const parts = [];
  for (const inst of ir) {
    if (inst.op === "circle") {
      parts.push(
        `<circle cx="${f(inst.cx)}" cy="${f(inst.cy)}" r="${f(inst.r)}" ${fillAttrs(inst)}/>`
      );
    } else if (inst.op === "polygon") {
      const pts = inst.points.map((p) => `${f(p.x)},${f(p.y)}`).join(" ");
      parts.push(`<polygon points="${pts}" ${fillAttrs(inst)}/>`);
    } else if (inst.op === "path") {
      const d = inst.segments
        .map((s) => {
          if (s.c === "M") return `M ${f(s.x)} ${f(s.y)}`;
          if (s.c === "L") return `L ${f(s.x)} ${f(s.y)}`;
          if (s.c === "Q") return `Q ${f(s.cx)} ${f(s.cy)} ${f(s.x)} ${f(s.y)}`;
          throw new Error(`未知 segment ${s.c}`);
        })
        .join(" ") + (inst.closed ? " Z" : "");
      parts.push(`<path d="${d}" ${fillAttrs(inst)}/>`);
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
