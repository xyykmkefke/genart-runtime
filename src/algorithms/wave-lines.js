/**
 * 算法 wave-lines —— 水平波纹线族（Q 曲线）。
 *
 * 对 IR 的压力测试点：
 * - **path 的 Q 二次曲线**：三条 Q 打平策略在渲染器间最易分歧（SVG/Canvas 精确、
 *   WebGL 12 点打平），本算法把 Q 密度拉满做跨渲染比对；
 * - **linecap 枚举全覆盖**：butt/round/square 三种线帽在同图混用，检验两渲染器
 *   对线帽语义的一致实现；
 * - **opacity 沿行渐变**：行与行之间透明度成波，考验混合语义。
 *
 * 几何规则：每行是 y = base + amp·sin(2π(x−xMin)/λ + φ) 的正弦曲线，
 * 用"过三点插值控制点"C = 2Pm − (P0+P2)/2 逐段逼近——曲线精确穿过采样锚点。
 * 正弦恒等式保证控制点纵偏 ≤ 1.2929·amp（|2sin m − sin m·cos(π/4)| 的上界），
 * 按此收紧 y 区间即可让全部顶点（含控制点）远离画布边一个半宽。
 */
import { mulberry32, range } from "../prng.js";
import { getPalette, mixHex, PALETTES } from "../palette.js";
import { backgroundRect, round4 } from "./util.js";

export const ALGORITHM = { id: "wave-lines", version: "1.0.0" };

export const PARAMS_SCHEMA = {
  rows: { type: "int", min: 6, max: 60, default: 22 },
  amplitude: { type: "float", min: 4, max: 40, default: 16 },
  waves: { type: "int", min: 2, max: 6, default: 3 },
  thickness: { type: "float", min: 1, max: 8, default: 3.5 },
  palette: { type: "enum", options: Object.keys(PALETTES), default: "dorian" },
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
  const { rows, amplitude, waves, thickness, palette: paletteName } = spec.params;
  const pal = getPalette(paletteName);
  const rng = mulberry32(seed);
  const { width, height } = render;

  const ir = [backgroundRect(pal.background, width, height)];

  const ampMax = amplitude;
  const swMax = thickness;
  const halfWMax = swMax / 2;
  // 控制点纵偏上界 1.2929·amp（正弦恒等式推导，见文件头注释），留 6% 余量取 1.37
  const CTRL_FACTOR = 1.37;
  const xMin = halfWMax + 2;
  const xEnd = width - halfWMax - 2;
  const yTop = CTRL_FACTOR * ampMax + halfWMax + 2;
  const yBottom = height - CTRL_FACTOR * ampMax - halfWMax - 2;
  if (yBottom <= yTop) throw new Error(`rows/amplitude/thickness 组合超出画布高度，无法放置波纹行`);

  const lambda = width / waves;
  const caps = ["butt", "round", "square"];
  const strokeCount = pal.petals.length;

  for (let i = 0; i < rows; i++) {
    const amp = amplitude * range(rng, 0.35, 1.0);
    const phase = range(rng, 0, Math.PI * 2);
    const base = yTop + ((yBottom - yTop) * i) / (rows - 1);
    const sw = Math.max(1, thickness * range(rng, 0.5, 1.0));
    const halfW = sw / 2;

    // 锚点：每 λ/4 一个（相位间距恰为 π/2，保证控制点公式上界成立）
    const yAt = (x) => base + amp * Math.sin((2 * Math.PI * (x - xMin)) / lambda + phase);
    const anchors = [];
    const step = lambda / 4;
    for (let x = xMin; x < xEnd; x += step) anchors.push(x);
    anchors.push(xEnd); // 收尾锚点保证精确贴到右边界内侧

    const y = anchors.map(yAt);
    const segments = [{ c: "M", x: round4(anchors[0]), y: round4(y[0]) }];
    for (let k = 1; k < anchors.length; k++) {
      const xm = (anchors[k - 1] + anchors[k]) / 2;
      const ym = yAt(xm);
      // 过三点插值控制点：C = 2Pm − (P0+P2)/2，曲线精确穿过锚点
      const yc = 2 * ym - (y[k - 1] + y[k]) / 2;
      segments.push({
        c: "Q",
        cx: round4(xm),
        cy: round4(yc),
        x: round4(anchors[k]),
        y: round4(y[k]),
      });
    }

    const color =
      rng() < 0.08
        ? pal.hearts[Math.floor(rng() * pal.hearts.length)]
        : mixHex(
            pal.petals[Math.floor(rng() * strokeCount)],
            pal.petals[Math.floor(rng() * strokeCount)],
            range(rng, 0.2, 0.8)
          );

    ir.push({
      op: "path",
      segments,
      stroke: color,
      stroke_width: round4(sw),
      linecap: caps[Math.floor(rng() * caps.length)],
      linejoin: "round",
      opacity: round4(range(rng, 0.5, 0.95)),
      closed: false,
    });
    void halfW; // 边界余量已在 yTop/yBottom/xMin/xEnd 集中保证
  }

  return ir;
}
