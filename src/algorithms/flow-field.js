/**
 * 算法 flow-field —— 确定性流场线条。
 *
 * 对 IR 的压力测试点：
 * - **描边表达力**：线条是 stroke（无 fill），这正是 ir/1 扩展 stroke 字段的动机；
 * - **指令量**：数百条曲线 × 数十步 → 数万段 segment，考验 IR 与双渲染器的规模上限。
 *
 * 确定性契约：流场系数、曲线起点、颜色全部来自 seed 派生的 mulberry32；
 * 位置积分用 round4 截断，保证 SVG 与 Canvas 消费的数值完全一致。
 */
import { mulberry32, range } from "../prng.js";
import { getPalette, mixHex, PALETTES } from "../palette.js";
import { backgroundRect, round4 } from "./util.js";

export const ALGORITHM = { id: "flow-field", version: "1.0.0" };

export const PARAMS_SCHEMA = {
  curves: { type: "int", min: 100, max: 2000, default: 800 },
  steps: { type: "int", min: 16, max: 96, default: 48 },
  stepLen: { type: "float", min: 1.5, max: 6, default: 3 },
  palette: { type: "enum", options: Object.keys(PALETTES), default: "dorian" },
};

/** 按 schema 校验 params（float 类型为 M0 新增，未知字段报错、缺失补默认）。 */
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

/**
 * 生成 IR。流场角度函数 = 三个 seeded 正弦分量叠加（够平滑、够随机、可复现）。
 */
export function generate(spec, render) {
  const { seed } = spec;
  const { curves, steps, stepLen, palette: paletteName } = spec.params;
  const pal = getPalette(paletteName);
  const rng = mulberry32(seed);
  const { width, height } = render;

  const ir = [backgroundRect(pal.background, width, height)];

  // 流场：angle(x, y) = Σ ai * sin(xi*fi + yi*gi + pi)，系数由 seed 决定
  const field = [];
  for (let i = 0; i < 3; i++) {
    field.push({
      a: range(rng, 0.4, 1.0) * (i === 0 ? 1 : 0.5 / i),
      f: range(rng, 0.0012, 0.004),
      g: range(rng, 0.0012, 0.004),
      p: range(rng, 0, Math.PI * 2),
    });
  }
  const angleAt = (x, y) => {
    let sum = 0;
    for (const c of field) {
      sum += c.a * Math.sin(x * c.f + y * c.g + c.p);
    }
    return sum;
  };

  const strokeCount = pal.petals.length;
  for (let i = 0; i < curves; i++) {
    // 起点全域均匀撒点（含 2% 边距）
    let x = range(rng, width * 0.02, width * 0.98);
    let y = range(rng, height * 0.02, height * 0.98);
    const segments = [{ c: "M", x: round4(x), y: round4(y) }];
    for (let s = 0; s < steps; s++) {
      const a = angleAt(x, y);
      x += stepLen * Math.cos(a);
      y += stepLen * Math.sin(a);
      // 出画布即止。边距 = 描边半宽上限（stroke_width ∈ [1.0, 2.2] → 1.1），
      // 保证墨迹不越界（G6 口径：顶点允许区间按半宽收缩）。
      const EDGE = 1.1;
      if (x < EDGE || x > width - EDGE || y < EDGE || y > height - EDGE) break;
      segments.push({ c: "L", x: round4(x), y: round4(y) });
    }
    if (segments.length < 2) continue; // 起步即出界，跳过（不输出残线）

    const ca = pal.petals[Math.floor(rng() * strokeCount)];
    const cb = pal.petals[Math.floor(rng() * strokeCount)];
    ir.push({
      op: "path",
      segments,
      stroke: mixHex(ca, cb, range(rng, 0.2, 0.8)),
      stroke_width: round4(range(rng, 1.0, 2.2)),
      linecap: "round",
      linejoin: "round",
      opacity: round4(range(rng, 0.45, 0.85)),
      closed: false,
    });
  }

  return ir;
}
