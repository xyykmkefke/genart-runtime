/**
 * 算法 packed-circles —— 贪心圆填充。
 *
 * 对 IR 的压力测试点：
 * - **circle 指令的规模化**：数百个圆，考验渲染器状态切换与绘制次数；
 * - **循环确定性**：贪心放置的每一步都依赖此前全部结果，任何随机顺序漂移都会
 *   被放大成完全不同的图——是对 PRNG 序列确定性的最严格检验。
 *
 * 放置规则：attempts 次随机投点，从 maxR 逐级收缩到 minR，找到不与已放圆重叠
 * （含 gap 间距）的第一个半径即放置；纯 O(N²) 线性扫，无哈希/浮点技巧，
 * 确保两次运行逐字节同路径。
 */
import { mulberry32, range } from "../prng.js";
import { getPalette, mixHex, PALETTES } from "../palette.js";
import { backgroundRect, round4 } from "./util.js";

export const ALGORITHM = { id: "packed-circles", version: "1.0.0" };

export const PARAMS_SCHEMA = {
  minR: { type: "float", min: 2, max: 10, default: 3 },
  maxR: { type: "float", min: 8, max: 40, default: 20 },
  attempts: { type: "int", min: 500, max: 6000, default: 3000 },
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
  // 跨字段约束必须在构建期拦住：否则包能成功构建并签发指纹，却在 generate 时才抛错。
  if (out.minR >= out.maxR) {
    throw new Error(`minR 必须小于 maxR，收到 minR=${out.minR}, maxR=${out.maxR}`);
  }
  return out;
}

export function generate(spec, render) {
  const { seed } = spec;
  const { minR, maxR, attempts, palette: paletteName } = spec.params;
  if (minR >= maxR) throw new Error("minR 必须小于 maxR");
  const pal = getPalette(paletteName);
  const rng = mulberry32(seed);
  const { width, height } = render;

  const ir = [backgroundRect(pal.background, width, height)];
  const placed = []; // {x, y, r}
  const SHRINK_STEPS = 8;
  const GAP = 1.5; // 圆间距，边缘留白感

  for (let i = 0; i < attempts; i++) {
    const x = range(rng, 0, width);
    const y = range(rng, 0, height);
    for (let s = 0; s < SHRINK_STEPS; s++) {
      const r = maxR - ((maxR - minR) * s) / (SHRINK_STEPS - 1);
      if (!fits(x, y, r, placed, width, height, GAP)) continue;
      const ca = pal.petals[Math.floor(rng() * pal.petals.length)];
      const cb = pal.petals[Math.floor(rng() * pal.petals.length)];
      ir.push({
        op: "circle",
        cx: round4(x),
        cy: round4(y),
        r: round4(r),
        fill: mixHex(ca, cb, range(rng, 0.25, 0.75)),
        opacity: round4(range(rng, 0.7, 0.95)),
      });
      placed.push({ x, y, r });
      break;
    }
  }

  return ir;
}

function fits(x, y, r, placed, width, height, gap) {
  // 边界：圆心可以贴边，但圆体不出画布（越界留给 G6，这里保证几何合理）
  if (x - r < 0 || x + r > width || y - r < 0 || y + r > height) return false;
  for (const p of placed) {
    const dx = x - p.x;
    const dy = y - p.y;
    const rr = r + p.r + gap;
    if (dx * dx + dy * dy < rr * rr) return false;
  }
  return true;
}
