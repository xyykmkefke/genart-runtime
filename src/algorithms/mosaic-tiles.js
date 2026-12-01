/**
 * 算法 mosaic-tiles —— 抖动网格马赛克拼贴。
 *
 * 对 IR 的压力测试点：
 * - **polygon 指令的规模化**：数百至上千个四边形，每个顶点独立，考验
 *   渲染器批量 polygon 路径吞吐与 IR 体积上限；
 * - **skip 分支的确定性**：跳格判定消耗 RNG 但不消耗取色 RNG，两条消耗路径
 *   必须逐运行一致——是对"分支即状态"确定性纪律的直接检验。
 *
 * 几何规则：cols×rows 网格，每格内缩 gap 后四角再各自向内随机收缩 0.4~1.0 倍
 * gap 形成不规则四边形——顶点永远落在画布内（G6 fill 顶点区间 [0, width] 的
 * 真子集），跳过的格子露出背景形成呼吸感。
 */
import { mulberry32, range } from "../prng.js";
import { getPalette, mixHex, PALETTES } from "../palette.js";
import { backgroundRect, round4 } from "./util.js";

export const ALGORITHM = { id: "mosaic-tiles", version: "1.0.0" };

export const PARAMS_SCHEMA = {
  cols: { type: "int", min: 8, max: 40, default: 20 },
  rows: { type: "int", min: 8, max: 40, default: 20 },
  skipRate: { type: "float", min: 0, max: 0.5, default: 0.12 },
  accentRate: { type: "float", min: 0, max: 0.5, default: 0.08 },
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

export function generate(spec, render) {
  const { seed } = spec;
  const { cols, rows, skipRate, accentRate, palette: paletteName } = spec.params;
  const pal = getPalette(paletteName);
  const rng = mulberry32(seed);
  const { width, height } = render;

  const ir = [backgroundRect(pal.background, width, height)];
  const cellW = width / cols;
  const cellH = height / rows;
  const GAP_RATIO = 0.12; // 格间距占格子短边的比例

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      // 跳格分支：先消耗一个 rng，再决定后续是否取色（两条路径各自确定）
      if (rng() < skipRate) continue;

      const x0 = c * cellW;
      const y0 = r * cellH;
      const x1 = x0 + cellW;
      const y1 = y0 + cellH;
      const gap = Math.min(cellW, cellH) * GAP_RATIO;

      // 四角各自向内收缩 inset ∈ [0.4, 1.0]×gap → 顶点必在画布内
      const itl = gap * range(rng, 0.4, 1.0);
      const itr = gap * range(rng, 0.4, 1.0);
      const ibr = gap * range(rng, 0.4, 1.0);
      const ibl = gap * range(rng, 0.4, 1.0);
      const points = [
        { x: round4(x0 + itl), y: round4(y0 + itl) },
        { x: round4(x1 - itr), y: round4(y0 + itr) },
        { x: round4(x1 - ibr), y: round4(y1 - ibr) },
        { x: round4(x0 + ibl), y: round4(y1 - ibl) },
      ];

      // 取色：accentRate 概率用花心色提亮，其余混合两片花瓣色
      const color =
        rng() < accentRate
          ? pal.hearts[Math.floor(rng() * pal.hearts.length)]
          : mixHex(
              pal.petals[Math.floor(rng() * pal.petals.length)],
              pal.petals[Math.floor(rng() * pal.petals.length)],
              range(rng, 0.2, 0.8)
            );

      ir.push({
        op: "polygon",
        points,
        fill: color,
        opacity: round4(range(rng, 0.75, 1.0)),
      });
    }
  }

  return ir;
}
