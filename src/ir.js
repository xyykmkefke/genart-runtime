/**
 * IR 中间表示（Intermediate Representation）。
 *
 * 设计要点（立项方案 §4.1）：
 * - 算法不直接画，而是输出一份与渲染器无关的几何指令集；
 * - 渲染器后端（SVG / Canvas / 未来 WebGL）各自消费同一份 IR 出图；
 * - IR 指令必须是纯数据（可 JSON 序列化），不含任何渲染器 API 调用。
 *
 * M0 支持的指令（极简集）：
 *   { op: "circle",   cx, cy, r,  fill?/stroke?+stroke_width?, opacity? }
 *   { op: "polygon",  points: [{x,y}...], fill?/stroke?+stroke_width?, opacity? }
 *   { op: "path",     segments: [{c:"M",x,y},{c:"L",x,y},{c:"Q",cx,cy,x,y}...], fill?/stroke?+stroke_width?, opacity?, closed? }
 *
 * 上色规则（ir/1 扩展，向后兼容）：
 * - fill 与 stroke 至少其一；stroke 必须带正数 stroke_width；
 * - 可选 linecap（butt/round/square，默认 butt）与 linejoin（miter/round/bevel，默认 miter）；
 *   仅对 stroke 生效。尖角折线必须用 round——miter 尖峰的截断在两渲染器间不一致（实测教训）；
 * - 颜色一律 "#rrggbb" 十六进制，禁止 rgba/命名色（保证两渲染器解析一致）；
 * - opacity 是元素级语义（对应 SVG opacity 属性 / Canvas ctx.globalAlpha），
 *   同时作用于 fill 与 stroke。
 */

export const IR_VERSION = "ir/1";

const HEX_RE = /^#[0-9a-f]{6}$/;

function assertHexColor(color, where) {
  if (typeof color !== "string" || !HEX_RE.test(color)) {
    throw new Error(`IR 校验失败（${where}）: 颜色必须是 "#rrggbb"，收到 ${JSON.stringify(color)}`);
  }
}

/** fill/stroke 校验：至少其一；stroke 必须带 stroke_width。 */
function assertPaint(inst, where) {
  if (inst.fill === undefined && inst.stroke === undefined) {
    throw new Error(`${where}: fill 与 stroke 至少其一`);
  }
  if (inst.fill !== undefined) assertHexColor(inst.fill, where);
  if (inst.stroke !== undefined) {
    assertHexColor(inst.stroke, where);
    assertFiniteNumber(inst.stroke_width, "stroke_width", where);
    if (inst.stroke_width <= 0) throw new Error(`${where}: stroke_width 必须为正`);
    if (inst.linecap !== undefined && !["butt", "round", "square"].includes(inst.linecap)) {
      throw new Error(`${where}: linecap 必须是 butt/round/square，收到 ${JSON.stringify(inst.linecap)}`);
    }
    if (inst.linejoin !== undefined && !["miter", "round", "bevel"].includes(inst.linejoin)) {
      throw new Error(`${where}: linejoin 必须是 miter/round/bevel，收到 ${JSON.stringify(inst.linejoin)}`);
    }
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
export function validateIR(ir, render = {}) {
  // 尺寸漏传时下面所有比较都会对上 undefined（静默失控），尺寸 0/负数则没有意义；
  // 守门员必须先把 render 本身校验掉，否则调用方拿到的是 destructure TypeError。
  if (!render || typeof render !== "object" || Array.isArray(render)) {
    throw new Error(`validateIR: render 必须是 {width,height} 对象，收到 ${JSON.stringify(render)}`);
  }
  const { width, height } = render;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`validateIR: width/height 必须是正数，收到 ${JSON.stringify({ width, height })}`);
  }
  if (!Array.isArray(ir)) throw new Error("IR 必须是指令数组");
  for (let i = 0; i < ir.length; i++) {
    const inst = ir[i];
    const where = `指令 #${i}`;
    if (!inst || typeof inst.op !== "string") throw new Error(`${where}: 缺少 op`);
    if (inst.op === "circle") {
      assertFiniteNumber(inst.cx, "cx", where);
      assertFiniteNumber(inst.cy, "cy", where);
      assertFiniteNumber(inst.r, "r", where);
      if (inst.r < 0) throw new Error(`${where}: r 不能为负`);
      assertPaint(inst, where);
      if (inst.opacity !== undefined) clamp01(inst.opacity, "opacity", where);
    } else if (inst.op === "polygon") {
      if (!Array.isArray(inst.points) || inst.points.length < 3) {
        throw new Error(`${where}: polygon 至少 3 个点`);
      }
      for (let j = 0; j < inst.points.length; j++) {
        const p = inst.points[j];
        if (!p || typeof p !== "object") throw new Error(`${where}: polygon 第 ${j} 个点必须是 {x,y} 对象`);
        assertFiniteNumber(p.x, "x", where);
        assertFiniteNumber(p.y, "y", where);
      }
      assertPaint(inst, where);
      if (inst.opacity !== undefined) clamp01(inst.opacity, "opacity", where);
    } else if (inst.op === "path") {
      if (!Array.isArray(inst.segments) || inst.segments.length < 2) {
        throw new Error(`${where}: path 至少 2 个 segment`);
      }
      for (let j = 0; j < inst.segments.length; j++) {
        const seg = inst.segments[j];
        if (!seg || typeof seg !== "object" || typeof seg.c !== "string") {
          throw new Error(`${where}: path 第 ${j} 个 segment 必须是带 c 的对象`);
        }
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
      assertPaint(inst, where);
      if (inst.opacity !== undefined) clamp01(inst.opacity, "opacity", where);
    } else {
      throw new Error(`${where}: 未知的 op "${inst.op}"`);
    }
  }
  return true;
}
