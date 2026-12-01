/**
 * 算法 voronoi-shards —— 泰森多边形碎片。
 *
 * 对 IR 的压力测试点：
 * - **耳切三角化对任意凸多边形的适应性**：此前 polygon 都来自规则形状（矩形/旋转花瓣），
 *   本算法产出形状各异的凸多边形（3–8 顶点），每个都要过一遍耳切；
 * - **半平面裁剪的数值确定性**：垂直平分线裁剪全是浮点线性运算，顺序固定即结果固定，
 *   是"纯算术路径"确定性的代表样本（无分支 RNG 消耗）。
 *
 * 几何规则：N 个站点全域撒点；每个单元 = 画布矩形被其余 N-1 个站点的垂直平分线
 * 逐一半平面裁剪的剩余凸多边形。裁剪从画布矩形出发 → 全部顶点天然在画布内
 * （G6 fill 顶点区间 [0, width] 的真子集）。
 */
import { mulberry32, range } from "../prng.js";
import { getPalette, mixHex, PALETTES } from "../palette.js";
import { backgroundRect, round4 } from "./util.js";

export const ALGORITHM = { id: "voronoi-shards", version: "1.0.0" };

export const PARAMS_SCHEMA = {
  sites: { type: "int", min: 8, max: 120, default: 48 },
  accentRate: { type: "float", min: 0, max: 0.5, default: 0.06 },
  palette: { type: "enum", options: Object.keys(PALETTES), default: "nocturne" },
};

export function validateParams(params) {
  if (typeof params !== "object" || params === null) {
    throw new Error("params 必须是对象");
  }
  const out = {};
  for (const [key, rule] of Object.entries(PARAMS_SCHEMA)) {
    let v = params[key];
    if (v === undefined) v = rule.default;
    if (rule.type === "int") {
      if (!Number.isInteger(v) || v < rule.min || v > rule.max) {
        throw new Error(`参数 ${key} 必须是 [${rule.min}, ${rule.max}] 内的整数，收到 ${JSON.stringify(v)}`);
      }
    } else if (rule.type === "float") {
      if (typeof v !== "number" || !Number.isFinite(v) || v < rule.min || v > rule.max) {
        throw new Error(`参数 ${key} 必须是 [${rule.min}, ${rule.max}] 内的有限数，收到 ${JSON.stringify(v)}`);
      }
    } else if (rule.type === "enum") {
      if (!rule.options.includes(v)) {
        throw new Error(`参数 ${key} 必须是 ${rule.options.join("/")} 之一，收到 ${JSON.stringify(v)}`);
      }
    }
    out[key] = v;
  }
  const unknown = Object.keys(params).filter((k) => !(k in PARAMS_SCHEMA));
  if (unknown.length > 0) {
    throw new Error(`存在未定义的参数: ${unknown.join(", ")}`);
  }
  return out;
}

/** 用半平面 (p−m)·d ≤ 0 裁剪凸多边形（保留靠近 si 一侧），Sutherland-Hodgman 闭式。 */
function clipHalfPlane(poly, mx, my, dx, dy) {
  const out = [];
  const n = poly.length;
  const side = (p) => (p.x - mx) * dx + (p.y - my) * dy;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const sa = side(a);
    const sb = side(b);
    if (sa <= 0) out.push(a);
    if ((sa < 0 && sb > 0) || (sa > 0 && sb < 0)) {
      const t = sa / (sa - sb);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

export function generate(spec, render) {
  const { seed } = spec;
  const { sites, accentRate, palette: paletteName } = spec.params;
  const pal = getPalette(paletteName);
  const rng = mulberry32(seed);
  const { width, height } = render;

  const ir = [backgroundRect(pal.background, width, height)];

  // 站点全域撒点（RNG 只在这一段消耗，后续裁剪是纯算术）
  const pts = [];
  for (let i = 0; i < sites; i++) {
    pts.push({ x: range(rng, 0, width), y: range(rng, 0, height) });
  }

  const strokeCount = pal.petals.length;
  for (let i = 0; i < sites; i++) {
    // 从画布矩形出发，逐个被其余站点的垂直平分线裁剪
    let poly = [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height },
    ];
    const si = pts[i];
    for (let j = 0; j < sites && poly.length >= 3; j++) {
      if (j === i) continue;
      const sj = pts[j];
      const mx = (si.x + sj.x) / 2;
      const my = (si.y + sj.y) / 2;
      const dx = sj.x - si.x;
      const dy = sj.y - si.y;
      poly = clipHalfPlane(poly, mx, my, dx, dy);
    }
    if (poly.length < 3) continue; // 数值退化（站点重合极近时单元面积归零）

    const color =
      rng() < accentRate
        ? pal.hearts[Math.floor(rng() * pal.hearts.length)]
        : mixHex(
            pal.petals[Math.floor(rng() * strokeCount)],
            pal.petals[Math.floor(rng() * strokeCount)],
            range(rng, 0.2, 0.8)
          );

    ir.push({
      op: "polygon",
      points: poly.map((p) => ({ x: round4(p.x), y: round4(p.y) })),
      fill: color,
      opacity: round4(range(rng, 0.7, 0.98)),
    });
  }

  return ir;
}
