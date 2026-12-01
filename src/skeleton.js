/**
 * 骨架 schema v1（「可验证文生图」S2，宁窄勿宽）。
 *
 * 骨架 = 单主体扁平插画的**语义层**数据：有序部件列表（层叠顺序即绘制顺序）、
 * 两个画布尺寸。算法（skeleton-flat）负责把它风格化成 IR——seed 只控风格
 * （配色 / 细节抖动），骨架决定「画什么」，与扩散模型路线的分工见方向立项方案 §0。
 *
 * 设计输入是 S1 示范猫的实战结论（tools/demo-cat.mjs）：
 * - 部件间遮挡靠层叠顺序 + 底边埋进下层形状（耳底埋进头、围兜顶埋进头）；
 * - 尾环等附属 stroke 必须沿宿主路径，不能横贴；
 * - role 是**风格槽位**不是解剖学名称（雪人的扣子也可以用 pupil 槽）。
 *
 * 结构：
 * {
 *   canvas: { width: 100..4096, height: 100..4096 },
 *   parts: [                                // 1..200 个，有序
 *     // fill 部件（闭 合形状）
 *     { id, role, shape: { type: "ellipse", cx, cy, rx, ry }
 *                      | { type: "polygon", points: [{x,y}≥3] }
 *                      | { type: "path", segments: [M/L/Q ≥2] } },
 *     // stroke 部件（开放线）
 *     { id, role, segments: [M/L/Q ≥2], width: 1..80, linecap? }
 *   ]
 * }
 *
 * role 枚举（风格槽位，不是解剖学名称——雪人的扣子也可以用 pupil 槽）：
 *   fill:   body / accent / soft / eye / pupil / highlight / blush
 *   stroke: body / stripe / soft / line / whisker
 *
 * 硬规则：
 * - 所有坐标必须在 canvas 内（0..width / 0..height）——骨架语义上不允许出界，
 *   G6 在缩放后复核；
 * - blush 部件渲染时固定 opacity 0.5（腮红语义），其余 1.0；
 * - 未知字段一律拒绝（与 genart/1 的 additionalProperties:false 同哲学）。
 */

export const SKELETON_SCHEMA_VERSION = "skeleton/1";

export const FILL_ROLES = ["body", "accent", "soft", "eye", "pupil", "highlight", "blush"];
export const STROKE_ROLES = ["body", "stripe", "soft", "line", "whisker"];

const HEX_RE = /^#[0-9a-f]{6}$/;

function fail(msg) {
  throw new Error(`骨架校验失败: ${msg}`);
}

function assertFiniteNumber(v, name, where) {
  if (typeof v !== "number" || !Number.isFinite(v)) fail(`${where}: ${name} 必须是有限数字，收到 ${JSON.stringify(v)}`);
}

function assertInCanvas(v, name, max, where) {
  assertFiniteNumber(v, name, where);
  if (v < 0 || v > max) fail(`${where}: ${name}=${v} 超出画布 [0, ${max}]`);
}

function assertSegments(segments, canvas, where) {
  if (!Array.isArray(segments) || segments.length < 2) fail(`${where}: segments 至少 2 段`);
  // 首段必须是 M：SVG/Canvas 对以 L 开头的路径解释分叉（Canvas 隐式 moveTo，SVG 非法），
  // 且无起点时位移残差统计没有锚点
  if (segments[0].c !== "M") fail(`${where}.segments[0]: 首段必须是 M（moveto），收到 ${JSON.stringify(segments[0].c)}`);
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    const sw = `${where}.segments[${i}]`;
    if (s.c === "M" || s.c === "L") {
      assertInCanvas(s.x, "x", canvas.width, sw);
      assertInCanvas(s.y, "y", canvas.height, sw);
    } else if (s.c === "Q") {
      assertInCanvas(s.cx, "cx", canvas.width, sw);
      assertInCanvas(s.cy, "cy", canvas.height, sw);
      assertInCanvas(s.x, "x", canvas.width, sw);
      assertInCanvas(s.y, "y", canvas.height, sw);
    } else {
      fail(`${sw}: 不支持的 segment 类型 ${JSON.stringify(s.c)}（仅 M/L/Q）`);
    }
  }
}

function assertShape(shape, canvas, where) {
  if (!shape || typeof shape !== "object") fail(`${where}: 缺少 shape`);
  const unknown = Object.keys(shape).filter((k) => !["type", "cx", "cy", "rx", "ry", "x", "y", "w", "h", "points", "segments"].includes(k));
  if (unknown.length > 0) fail(`${where}: shape 存在未定义的字段: ${unknown.join(", ")}`);
  if (shape.type === "ellipse") {
    assertInCanvas(shape.cx, "cx", canvas.width, where);
    assertInCanvas(shape.cy, "cy", canvas.height, where);
    assertFiniteNumber(shape.rx, "rx", where);
    assertFiniteNumber(shape.ry, "ry", where);
    if (shape.rx <= 0 || shape.ry <= 0) fail(`${where}: rx/ry 必须为正`);
    // 圆形包络越界检查（椭圆近似为外接圆半径 max(rx,ry)）
    const r = Math.max(shape.rx, shape.ry);
    if (shape.cx - r < 0 || shape.cx + r > canvas.width || shape.cy - r < 0 || shape.cy + r > canvas.height) {
      fail(`${where}: 椭圆外接圆超出画布`);
    }
  } else if (shape.type === "rect") {
    // P3a：轴对齐矩形（fill 部件），渲染层映射为 4 点 polygon
    for (const k of ["x", "y", "w", "h"]) assertFiniteNumber(shape[k], k, where);
    if (shape.w <= 0 || shape.h <= 0) fail(`${where}: w/h 必须为正`);
    if (shape.x < 0 || shape.y < 0 || shape.x + shape.w > canvas.width || shape.y + shape.h > canvas.height) {
      fail(`${where}: 矩形超出画布`);
    }
  } else if (shape.type === "polygon") {
    if (!Array.isArray(shape.points) || shape.points.length < 3) fail(`${where}: polygon 至少 3 个点`);
    for (let i = 0; i < shape.points.length; i++) {
      assertInCanvas(shape.points[i].x, `points[${i}].x`, canvas.width, where);
      assertInCanvas(shape.points[i].y, `points[${i}].y`, canvas.height, where);
    }
  } else if (shape.type === "path") {
    assertSegments(shape.segments, canvas, where);
  } else {
    fail(`${where}: 未知 shape.type ${JSON.stringify(shape.type)}（仅 ellipse/rect/polygon/path）`);
  }
}

/**
 * 校验骨架。合法返回结构化副本（深拷贝，防调用方改内部状态）；非法抛错。
 */
export function validateSkeleton(skeleton) {
  if (!skeleton || typeof skeleton !== "object") fail("骨架必须是对象");
  const unknownTop = Object.keys(skeleton).filter((k) => !["canvas", "parts"].includes(k));
  if (unknownTop.length > 0) fail(`存在未定义的字段: ${unknownTop.join(", ")}`);

  const { canvas, parts } = skeleton;
  if (!canvas || typeof canvas !== "object") fail("缺少 canvas");
  const unknownCanvas = Object.keys(canvas).filter((k) => !["width", "height"].includes(k));
  if (unknownCanvas.length > 0) fail(`canvas 存在未定义的字段: ${unknownCanvas.join(", ")}`);
  for (const k of ["width", "height"]) {
    if (!Number.isInteger(canvas[k]) || canvas[k] < 100 || canvas[k] > 4096) {
      fail(`canvas.${k} 必须是 [100, 4096] 内的整数，收到 ${JSON.stringify(canvas[k])}`);
    }
  }

  if (!Array.isArray(parts) || parts.length < 1 || parts.length > 200) {
    fail("parts 必须是 1..200 个的数组");
  }

  const clean = {
    canvas: { width: canvas.width, height: canvas.height },
    parts: [],
  };
  const ids = new Set();
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const where = `parts[${i}]`;
    if (!p || typeof p !== "object") fail(`${where}: 必须是对象`);
    const unknown = Object.keys(p).filter((k) => !["id", "role", "shape", "segments", "width", "linecap"].includes(k));
    if (unknown.length > 0) fail(`${where}: 存在未定义的字段: ${unknown.join(", ")}`);
    if (typeof p.id !== "string" || p.id.length === 0 || p.id.length > 40) {
      fail(`${where}: id 必须是 1..40 字符的字符串`);
    }
    if (ids.has(p.id)) fail(`${where}: id "${p.id}" 重复`);
    ids.add(p.id);

    const isFill = p.shape !== undefined;
    const isStroke = p.segments !== undefined;
    if (isFill === isStroke) fail(`${where}: 必须且只能提供 shape（fill）或 segments（stroke）其一`);

    if (isFill) {
      if (!FILL_ROLES.includes(p.role)) {
        fail(`${where}: fill 部件 role 必须是 ${FILL_ROLES.join("/")}，收到 ${JSON.stringify(p.role)}`);
      }
      assertShape(p.shape, canvas, where);
      clean.parts.push({ id: p.id, role: p.role, shape: JSON.parse(JSON.stringify(p.shape)) });
    } else {
      if (!STROKE_ROLES.includes(p.role)) {
        fail(`${where}: stroke 部件 role 必须是 ${STROKE_ROLES.join("/")}，收到 ${JSON.stringify(p.role)}`);
      }
      assertFiniteNumber(p.width, "width", where);
      if (p.width < 1 || p.width > 80) fail(`${where}: width 必须在 [1, 80]，收到 ${p.width}`);
      if (p.linecap !== undefined && !["butt", "round", "square"].includes(p.linecap)) {
        fail(`${where}: linecap 必须是 butt/round/square`);
      }
      assertSegments(p.segments, canvas, where);
      clean.parts.push({
        id: p.id,
        role: p.role,
        segments: JSON.parse(JSON.stringify(p.segments)),
        width: p.width,
        ...(p.linecap !== undefined ? { linecap: p.linecap } : {}),
      });
    }
  }
  return clean;
}
