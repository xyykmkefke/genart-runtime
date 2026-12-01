/**
 * IR 中间表示（Intermediate Representation）。
 *
 * 设计要点（立项方案 §4.1）：
 * - 算法不直接画，而是输出一份与渲染器无关的几何指令集；
 * - 渲染器后端（SVG / Canvas / 未来 WebGL）各自消费同一份 IR 出图；
 * - IR 指令必须是纯数据（可 JSON 序列化），不含任何渲染器 API 调用。
 *
 * M0 支持的指令（极简集，够 radial-petals 用）：
 *   { op: "circle",   cx, cy, r,  fill }
 *   { op: "polygon",  points: [{x,y}...], fill, opacity? }
 *   { op: "path",     segments: [{c:"M",x,y},{c:"L",x,y},{c:"Q",cx,cy,x,y}...], fill, opacity?, closed? }
 *
 * 颜色一律用 "#rrggbb" 十六进制，禁止 rgba/命名色（保证两渲染器解析一致）。
 */

export const IR_VERSION = "ir/1";

const HEX_RE = /^#[0-9a-f]{6}$/;

function assertHexColor(color, where) {
  if (typeof color !== "string" || !HEX_RE.test(color)) {
    throw new Error(`IR 校验失败（${where}）: 颜色必须是 "#rrggbb"，收到 ${JSON.stringify(color)}`);
  }
}

function assertFiniteNumber(v, name, where) {
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new Error(`IR 校验失败（${where}）: ${name} 必须是有限数字，收到 ${JSON.stringify(v)}`);
  }
}

function clamp01(v, name, where) {
  assertFiniteNumber(v, name, where);
  if (v < 0 || v > 1) {
    throw new Error(`IR 校验失败（${where}）: ${name} 必须在 [0,1]，收到 ${v}`);
  }
}

/** 校验一份 IR 指令集（渲染前的守门员，两渲染器共用）。 */
export function validateIR(ir, { width, height }) {
  if (!Array.isArray(ir)) throw new Error("IR 必须是指令数组");
  for (let i = 0; i < ir.length; i++) {
    const inst = ir[i];
    const where = `指令 #${i}`;
    if (!inst || typeof inst.op !== "string") throw new Error(`${where}: 缺少 op`);
    const inBounds = (x, y) =>
      x >= 0 && x <= width && y >= 0 && y <= height;
    if (inst.op === "circle") {
      assertFiniteNumber(inst.cx, "cx", where);
      assertFiniteNumber(inst.cy, "cy", where);
      assertFiniteNumber(inst.r, "r", where);
      if (inst.r < 0) throw new Error(`${where}: r 不能为负`);
      assertHexColor(inst.fill, where);
      if (inst.opacity !== undefined) clamp01(inst.opacity, "opacity", where);
    } else if (inst.op === "polygon") {
      if (!Array.isArray(inst.points) || inst.points.length < 3) {
        throw new Error(`${where}: polygon 至少 3 个点`);
      }
      for (const p of inst.points) {
        assertFiniteNumber(p.x, "x", where);
        assertFiniteNumber(p.y, "y", where);
      }
      assertHexColor(inst.fill, where);
      if (inst.opacity !== undefined) clamp01(inst.opacity, "opacity", where);
    } else if (inst.op === "path") {
      if (!Array.isArray(inst.segments) || inst.segments.length < 2) {
        throw new Error(`${where}: path 至少 2 个 segment`);
      }
      for (const seg of inst.segments) {
        if (seg.c === "M" || seg.c === "L") {
          assertFiniteNumber(seg.x, "x", where);
          assertFiniteNumber(seg.y, "y", where);
        } else if (seg.c === "Q") {
          assertFiniteNumber(seg.cx, "cx", where);
          assertFiniteNumber(seg.cy, "cy", where);
          assertFiniteNumber(seg.x, "x", where);
          assertFiniteNumber(seg.y, "y", where);
        } else {
          throw new Error(`${where}: 不支持的 segment 类型 ${seg.c}`);
        }
      }
      assertHexColor(inst.fill, where);
      if (inst.opacity !== undefined) clamp01(inst.opacity, "opacity", where);
    } else {
      throw new Error(`${where}: 未知的 op "${inst.op}"`);
    }
    void inBounds; // 越界由 G6 门禁负责，IR 校验只管结构合法
  }
  return true;
}
