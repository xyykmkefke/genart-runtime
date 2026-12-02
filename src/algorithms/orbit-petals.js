/**
 * 算法 orbit-petals —— 轨道花瓣（动画示范算法，时序扩展首个实现）。
 *
 * 契约示范（spec/genart-animation-spec.md §4）：
 * - **骨架固定，姿态随时间**：花瓣的长度/宽度/颜色/角度抖动全部由 seed 固定，
 *   RNG 消耗路径与 t 无关（每帧同一条随机流）；t 只进入旋转角与呼吸缩放表达式；
 * - **循环**：旋转角 = t·2π·swirl（swirl 为整数圈数），呼吸 = sin(2π·(t+phase))，
 *   两者周期均为 1 → f(0) ≡ f(1)；
 * - generate(spec, render) ≡ generateFrame(spec, 0, render)——静态消费方零成本兼容。
 */
import { mulberry32, range } from "../prng.js";
import { getPalette, mixHex, PALETTES } from "../palette.js";
import { backgroundRect, round4 } from "./util.js";

export const ALGORITHM = { id: "orbit-petals", version: "1.0.0" };

export const PARAMS_SCHEMA = {
  petals: { type: "int", min: 6, max: 24, default: 10 },
  layers: { type: "int", min: 2, max: 5, default: 3 },
  swirl: { type: "int", min: 0, max: 3, default: 1 },
  breatheAmp: { type: "float", min: 0, max: 0.2, default: 0.06 },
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

/** 拉长椭圆（花瓣形）polygon：16 点，长轴沿瓣方向。 */
function petalPolygon(cx, cy, angle, rx, ry, wobble) {
  const pts = [];
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  for (let i = 0; i < 16; i++) {
    const th = (i / 16) * Math.PI * 2;
    // wobble 让每瓣略不规则（seed 固定，与 t 无关）
    const lx = (rx + wobble * Math.sin(th * 3)) * Math.cos(th);
    const ly = (ry + wobble * Math.sin(th * 3)) * Math.sin(th);
    pts.push({
      x: round4(cx + lx * cosA - ly * sinA),
      y: round4(cy + lx * sinA + ly * cosA),
    });
  }
  return pts;
}

/** 生成 IR：generate 是 t=0 的特例。 */
export function generate(spec, render) {
  return generateFrame(spec, 0, render);
}

export function generateFrame(spec, t, render) {
  const { seed } = spec;
  const { petals, layers, swirl, breatheAmp, palette: paletteName } = validateParams(spec.params);
  const pal = getPalette(paletteName);
  const rng = mulberry32(seed);
  const { width, height } = render;

  const ir = [backgroundRect(pal.background, width, height)];
  const cx = width / 2;
  const cy = height / 2;
  const rotation = t * Math.PI * 2 * swirl;
  const maxR = Math.min(width, height) * 0.44;

  // 骨架：全部由 seed 固定（RNG 与 t 无关）
  const skeleton = [];
  for (let l = 0; l < layers; l++) {
    const layerScale = 1 - l * (0.72 / layers);
    const phase = range(rng, 0, 1); // 每层呼吸相位（固定）
    for (let j = 0; j < petals; j++) {
      skeleton.push({
        angle: (j / petals) * Math.PI * 2 + range(rng, -0.02, 0.02),
        len: maxR * layerScale * range(rng, 0.82, 1.05),
        wid: maxR * layerScale * 0.16 * range(rng, 0.75, 1.15),
        wobble: maxR * 0.006 * range(rng, 0, 1),
        color: mixHex(
          pal.petals[Math.floor(rng() * pal.petals.length)],
          pal.petals[Math.floor(rng() * pal.petals.length)],
          range(rng, 0.2, 0.8)
        ),
        opacity: round4(range(rng, 0.6, 0.95)),
        phase,
        depth: l,
      });
    }
  }
  // 花心（骨架的一部分）
  const heart = {
    r: Math.min(width, height) * 0.055 * range(rng, 0.85, 1.1),
    color: pal.hearts[Math.floor(rng() * pal.hearts.length)],
  };

  // 包络收缩系数：花瓣径向最远点 = 层间外推 d + (len·breathe + wobble)，最坏相位下
  // 会超过画布内切半径（petals 24 / layers 5 / breatheAmp 0.2 时实测溢出 21px）。
  // 按最坏情况整体等比收缩（纯算术、不消耗 RNG、scale=1 时逐字节不变），
  // 保证所有顶点留在画布内——G6 对动画帧同样成立。
  const R_MAX = Math.min(width, height) / 2 - 0.5; // 0.5px 抗锯齿余量
  const breatheMax = 1 + breatheAmp; // sin 上界 1；下界只缩短，不影响越界
  let fitScale = 1;
  for (const s of skeleton) {
    const dMax = s.depth > 0 ? Math.max(width, height) * 0.02 * (s.depth + 1) : 0;
    const extent = dMax + s.len * breatheMax + s.wobble;
    if (extent > R_MAX) fitScale = Math.min(fitScale, R_MAX / extent);
  }

  // 姿态：旋转 + 分层呼吸（t 只进表达式）
  for (const s of skeleton) {
    const breathe = 1 + breatheAmp * Math.sin(Math.PI * 2 * (t + s.phase));
    const a = s.angle + rotation;
    const d = Math.max(width, height) * 0.02 * (s.depth + 1) * fitScale; // 层间外推距离
    const px = cx + Math.cos(a) * d * (s.depth > 0 ? 1 : 0);
    const py = cy + Math.sin(a) * d * (s.depth > 0 ? 1 : 0);
    ir.push({
      op: "polygon",
      points: petalPolygon(px, py, a, s.len * breathe * fitScale, s.wid * breathe * fitScale, s.wobble * fitScale),
      fill: s.color,
      opacity: s.opacity,
    });
  }
  ir.push({
    op: "circle",
    cx: round4(cx),
    cy: round4(cy),
    r: round4(heart.r * (1 + breatheAmp * 0.5 * Math.sin(Math.PI * 2 * t))),
    fill: heart.color,
    opacity: 0.95,
  });

  return ir;
}
