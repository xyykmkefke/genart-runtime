/**
 * 算法 bezier-ribbons —— 闭合贝塞尔月牙彩带。
 *
 * 对 IR 的压力测试点：
 * - **path fill 模式的首个真实覆盖**：此前所有 path 作品都是 stroke-only，
 *   WebGL 的 pathToPolyline + 耳切闭合三角化链路从未被真实作品压测过——
 *   本算法 fill-only + closed=true，把这条链路纳入门禁覆盖；
 * - **凹多边形耳切**：月牙（控制点同侧不等距）是凹四边形，比 voronoi 的凸单元
 *   更考验耳切的凹顶点处理；
 * - **贝塞尔凸包性质**：Q 曲线必在其控制点凸包内——只要 4 个控制点在画布内，
 *   墨迹必不越界（G6 fill 口径 margin=0，留 2px 余量）。
 *
 * 几何规则：每条彩带 = M a → Q(c1) b → Q(c2) a 闭合。控制点取中点垂线两侧
 * 不同偏移，同侧成月牙（凹）、异侧成透镜（凸）；出界偏移按比例收缩（确定性，不消耗 RNG）。
 */
import { mulberry32, range } from "../prng.js";
import { getPalette, mixHex, PALETTES } from "../palette.js";
import { backgroundRect, round4 } from "./util.js";

export const ALGORITHM = { id: "bezier-ribbons", version: "1.0.0" };

export const PARAMS_SCHEMA = {
  ribbons: { type: "int", min: 10, max: 90, default: 28 },
  curveRate: { type: "float", min: 0, max: 1, default: 0.55 },
  accentRate: { type: "float", min: 0, max: 0.5, default: 0.1 },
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
  const { ribbons, curveRate, accentRate, palette: paletteName } = spec.params;
  const pal = getPalette(paletteName);
  const rng = mulberry32(seed);
  const { width, height } = render;

  const ir = [backgroundRect(pal.background, width, height)];
  const MARGIN = 2;

  const strokeCount = pal.petals.length;
  for (let i = 0; i < ribbons; i++) {
    // 端点 a、b：a 全域撒点，b 沿随机方向偏移后裁回界内
    const ax = range(rng, MARGIN, width - MARGIN);
    const ay = range(rng, MARGIN, height - MARGIN);
    const dir = range(rng, 0, Math.PI * 2);
    const len = range(rng, width * 0.08, width * 0.3);
    const bx = Math.min(width - MARGIN, Math.max(MARGIN, ax + len * Math.cos(dir)));
    const by = Math.min(height - MARGIN, Math.max(MARGIN, ay + len * Math.sin(dir)));

    // 中点垂线方向两侧偏移；异侧=透镜（概率 curveRate），同侧=月牙
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    // 垂线单位向量（垂直于 ab）
    const dx = bx - ax;
    const dy = by - ay;
    const norm = Math.hypot(dx, dy) || 1;
    const px = -dy / norm;
    const py = dx / norm;
    const bow = len * range(rng, 0.15, 0.5);
    const bow2 = len * range(rng, 0.15, 0.5);
    const sameSide = rng() >= curveRate;
    const s2 = sameSide ? -1 : 1;
    let c1x = mx + px * bow;
    let c1y = my + py * bow;
    let c2x = mx + px * bow2 * s2;
    let c2y = my + py * bow2 * s2;
    // 控制点出界按比例收缩（贝塞尔凸包性质 → 墨迹随之收界内），不消耗 RNG。
    // 收缩基准点是中点，x/y 双向取最严者。
    const shrink = (cx, cy) => {
      let s = 1;
      for (const [target, v, lo, hi] of [
        [mx, cx, MARGIN, width - MARGIN],
        [my, cy, MARGIN, height - MARGIN],
      ]) {
        const off = v - target;
        if (off > 0) s = Math.min(s, (hi - target) / off);
        else if (off < 0) s = Math.min(s, (lo - target) / off);
      }
      return Math.max(0, Math.min(1, s));
    };
    const s1 = shrink(c1x, c1y);
    c1x = mx + (c1x - mx) * s1;
    c1y = my + (c1y - my) * s1;
    const sC2 = shrink(c2x, c2y);
    c2x = mx + (c2x - mx) * sC2;
    c2y = my + (c2y - my) * sC2;

    const color =
      rng() < accentRate
        ? pal.hearts[Math.floor(rng() * pal.hearts.length)]
        : mixHex(
            pal.petals[Math.floor(rng() * strokeCount)],
            pal.petals[Math.floor(rng() * strokeCount)],
            range(rng, 0.2, 0.8)
          );

    ir.push({
      op: "path",
      segments: [
        { c: "M", x: round4(ax), y: round4(ay) },
        { c: "Q", cx: round4(c1x), cy: round4(c1y), x: round4(bx), y: round4(by) },
        { c: "Q", cx: round4(c2x), cy: round4(c2y), x: round4(ax), y: round4(ay) },
      ],
      fill: color,
      opacity: round4(range(rng, 0.5, 0.92)),
      closed: true,
    });
  }

  return ir;
}
