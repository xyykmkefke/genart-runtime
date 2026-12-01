/**
 * 示例算法 radial-petals —— 放射花瓣。
 *
 * 确定性契约（立项方案 §4.2）：
 * - 随机性全部来自 seed 派生的 mulberry32，禁止 Math.random()；
 * - 不依赖 Date / performance.now() / 环境；
 * - 同 seed 同 params 同算法版本 → 输出的 IR 逐字节一致（有 G3 门禁保障）。
 *
 * 输入 params（由 PARAMS_SCHEMA 定义，运行时据此校验）：
 *   symmetry  整数 3–16，花瓣对称数
 *   layers    整数 1–6，层数（内层花瓣短、颜色深）
 *   palette   调色板名（palette.js 注册表全部键）
 */
import { mulberry32, range, intRange } from "../prng.js";
import { getPalette, mixHex, PALETTES } from "../palette.js";

export const ALGORITHM = { id: "radial-petals", version: "1.0.0" };

export const PARAMS_SCHEMA = {
  symmetry: { type: "int", min: 3, max: 16, default: 8 },
  layers: { type: "int", min: 1, max: 6, default: 5 },
  palette: { type: "enum", options: Object.keys(PALETTES), default: "dorian" },
};

/** 按 schema 校验 params（未知字段报错、缺失字段取默认值——显式而非静默）。 */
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

/** 坐标统一保留 4 位小数，保证 SVG 序列化与数值路径完全一致。 */
function round4(v) {
  return Math.round(v * 10000) / 10000;
}

/**
 * 生成 IR。
 * @param {{seed:number, params:object}} spec 作品包核心字段
 * @param {{width:number, height:number}} render 渲染目标尺寸
 * @returns {Array} IR 指令数组
 */
export function generate(spec, render) {
  const { seed } = spec;
  const { symmetry, layers, palette } = spec.params;
  const pal = getPalette(palette);
  const rng = mulberry32(seed);
  const { width, height } = render;
  const cx = width / 2;
  const cy = height / 2;
  const ir = [];

  // 背景：全画布矩形（polygon 四点）
  ir.push({
    op: "polygon",
    points: [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height },
    ],
    fill: pal.background,
  });

  const maxR = (Math.min(width, height) / 2) * 0.92;
  const rot0 = range(rng, 0, Math.PI * 2); // 整体起始角度由 seed 决定

  for (let layer = layers - 1; layer >= 0; layer--) {
    // 外层花瓣长、内层短；长度比例随 seed 抖动
    const layerLen = maxR * (0.28 + 0.72 * ((layer + 1) / layers)) * range(rng, 0.92, 1.0);
    const petalWidth = range(rng, 0.3, 0.45); // 花瓣宽/长比
    const colorLo = layer === 0 ? pal.hearts : pal.petals;
    const colorHi = pal.petals;
    const baseA = pal.petals[intRange(rng, 0, pal.petals.length)];
    const baseB = pal.petals[intRange(rng, 0, pal.petals.length)];

    for (let i = 0; i < symmetry; i++) {
      const theta = rot0 + (i * Math.PI * 2) / symmetry + range(rng, -0.06, 0.06);
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const len = layerLen * range(rng, 0.9, 1.0);
      const w = len * petalWidth;

      // 花瓣轮廓：局部坐标（+x 指向外），M 基部 → Q 外侧 → 瓣尖 → Q 内侧 → 回基部
      const r0 = len * 0.12; // 基部离圆心距离
      const tip = { x: r0 + len, y: 0 };
      const ctrlOuter = { x: r0 + len * 0.45, y: w };
      const ctrlInner = { x: r0 + len * 0.45, y: -w };
      const base = { x: r0, y: 0 };
      const toWorld = (p) => ({
        x: round4(cx + p.x * cos - p.y * sin),
        y: round4(cy + p.x * sin + p.y * cos),
      });
      const wBase = toWorld(base);
      const wTip = toWorld(tip);
      const wCtrlO = toWorld(ctrlOuter);
      const wCtrlI = toWorld(ctrlInner);

      // G6 不越界：Q 曲线在其三控制点凸包内，四点全在画布内即可保证整片花瓣不出界。
      // 出界花瓣整片跳过（RNG 消耗顺序不变，确定性不受影响）。
      const worldPts = [wBase, wTip, wCtrlO, wCtrlI];
      if (worldPts.some((p) => p.x < 0 || p.x > width || p.y < 0 || p.y > height)) continue;

      ir.push({
        op: "path",
        segments: [
          { c: "M", ...wBase },
          { c: "Q", cx: wCtrlO.x, cy: wCtrlO.y, x: wTip.x, y: wTip.y },
          { c: "Q", cx: wCtrlI.x, cy: wCtrlI.y, x: wBase.x, y: wBase.y },
        ],
        fill: mixHex(colorLo[intRange(rng, 0, colorLo.length)], colorHi[intRange(rng, 0, colorHi.length)], (layer + 1) / (layers + 1)),
        opacity: round4(0.85 + 0.1 * (layer / layers)),
        closed: true,
      });
    }
  }

  // 花心：几颗同心圆，颜色由 seed 决定
  const heartR = maxR * 0.16;
  for (let i = 0; i < 3; i++) {
    ir.push({
      op: "circle",
      cx: round4(cx),
      cy: round4(cy),
      r: round4(heartR * (1 - i * 0.3)),
      fill: pal.hearts[i % pal.hearts.length],
      opacity: round4(0.9 + 0.05 * i),
    });
  }

  return ir;
}
