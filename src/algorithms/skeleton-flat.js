/**
 * skeleton-flat —— 骨架扁平插画算法（「可验证文生图」S2）。
 *
 * 分工契约（方向立项方案 §0/§3）：
 * - 骨架（params.skeleton）决定「画什么」：形状、层叠、粗细，**逐坐标尊重**；
 * - seed 只决定「穿什么外衣」：从调色板候选中按角色对比度约束选色 + 细节抖动；
 * - 同骨架异 seed → 同形异色（换外衣）；同骨架同 seed → 逐字节一致。
 *
 * 风格化规则（全部确定性）：
 * - 背景 = 调色板背景（骨架不自带背景，G5 以首指令为基准）；
 * - 每个角色从调色板候选色中挑选，候选先按**与背景的对比度**过滤
 *   （S1 实战教训：G5 拿元素与背景比，深瞳在深背景上会隐身）：
 *     body/soft/eye/whisker/highlight → 强对比候选（≥3.0）
 *     accent/blush/pupil/line        → 可见候选（≥1.2）+ 相对明度约束
 *     stripe                          → 比身体更暗的可见候选，否则 arithmetic 加深
 * - pupil 必须明显暗于 eye（relativeLuminance < 0.6×eye），否则由 eye 加深合成；
 * - blush 固定 opacity 0.5（腮红语义）；
 * - jitter 只作用于 whisker/line 细节线（胡须/嘴——自然散开感），端点级偏移后
 *   按半宽收缩夹回画布（clamp 是纯算术，不破坏确定性）；stripe 不抖——
 *   S1 教训：附属线必须贴合宿主形状，抖了会脱离轮廓。
 *
 * 几何：骨架坐标按 min 缩放等比映射到 render 并居中；ellipse rx=ry 走 circle，
 * 否则 48 边形逼近（确定性数学，无 RNG）。
 */
import { mulberry32, range } from "../prng.js";
import { getPalette, mixHex, PALETTES } from "../palette.js";
import { validateSkeleton, SKELETON_SCHEMA_VERSION } from "../skeleton.js";
import { relativeLuminance, contrastRatio } from "../gates.js";
import { round4, backgroundRect } from "./util.js";

export const ALGORITHM = {
  id: "skeleton-flat",
  version: "1.0.0",
  name: "骨架扁平插画",
  schema: SKELETON_SCHEMA_VERSION,
};

export const PARAMS_SCHEMA = {
  skeleton: { type: "skeleton", description: "骨架 JSON（skeleton/1，见 src/skeleton.js）" },
  palette: { type: "enum", options: Object.keys(PALETTES), default: "dorian" },
  jitter: { type: "number", min: 0, max: 8, default: 2, description: "whisker/line 细节线抖动幅度（骨架像素）" },
};

export function validateParams(params = {}) {
  const unknown = Object.keys(params).filter((k) => !["skeleton", "palette", "jitter"].includes(k));
  if (unknown.length > 0) throw new Error(`skeleton-flat 存在未定义的参数: ${unknown.join(", ")}`);
  if (params.skeleton === undefined) throw new Error("skeleton-flat 必须提供 params.skeleton");
  const clean = {
    skeleton: validateSkeleton(params.skeleton),
    palette: params.palette ?? PARAMS_SCHEMA.palette.default,
    jitter: params.jitter ?? PARAMS_SCHEMA.jitter.default,
  };
  if (typeof clean.palette !== "string" || !PALETTES[clean.palette]) {
    throw new Error(`未知调色板 ${JSON.stringify(clean.palette)}`);
  }
  if (typeof clean.jitter !== "number" || !Number.isFinite(clean.jitter) || clean.jitter < 0 || clean.jitter > 8) {
    throw new Error(`jitter 必须在 [0, 8]，收到 ${clean.jitter}`);
  }
  return clean;
}

// ————— 风格层：角色 → 颜色（确定性；先过滤候选、后 RNG 挑选） —————

export function assignColors(rng, pal) {
  const bg = pal.background;
  const all = [...pal.petals, ...pal.hearts];
  const strong = all.filter((c) => contrastRatio(c, bg) >= 3.0);
  const visible = all.filter((c) => contrastRatio(c, bg) >= 1.2);
  if (strong.length === 0 || visible.length === 0) {
    throw new Error(`调色板 "${Object.keys(PALETTES).find((k) => PALETTES[k] === pal)}" 无可用候选色`);
  }

  /** 从列表挑一个（消费一次 RNG）；空列表走确定性兜底（不消费）。 */
  const pickColor = (list, fallback) => (list.length > 0 ? list[Math.floor(rng() * list.length) % list.length] : fallback);

  const body = pickColor(strong);
  const bodyLum = relativeLuminance(body);

  const softList = strong.filter((c) => relativeLuminance(c) > bodyLum && c !== body);
  const soft = pickColor(softList, body);

  const accentList = visible.filter((c) => c !== body && c !== soft);
  const accent = pickColor(accentList, visible[0]);

  const eyeList = strong.filter((c) => c !== body && c !== soft);
  const eye = pickColor(eyeList, body);
  const eyeLum = relativeLuminance(eye);

  const pupilList = visible.filter((c) => relativeLuminance(c) < eyeLum * 0.6);
  const pupil = pickColor(pupilList, mixHex(eye, "#000000", 0.45));

  // highlight：可见候选中最亮者（确定性挑选，不消费 RNG）
  const highlight = [...visible].sort((a, b) => relativeLuminance(b) - relativeLuminance(a))[0];

  // blush 画在 body 上（腮红语义）：要求与 body 对比 ≥1.3，否则会成灰斑
  const blushList = visible.filter(
    (c) => c !== body && c !== eye && c !== soft && contrastRatio(c, body) >= 1.3
  );
  const blush = pickColor(blushList, accent);

  const stripeList = visible.filter((c) => relativeLuminance(c) < bodyLum);
  const stripe = pickColor(stripeList, mixHex(body, "#000000", 0.3));

  const softLum = relativeLuminance(soft);
  // line 要在 soft（口鼻区/面板）上读得清：除比 soft 暗外，还要求与 soft 对比 ≥1.8
  //（S1/G5 教训的对偶：G5 只查 vs 背景，下层可见性必须自己在风格层保证）
  const lineList = visible.filter((c) => relativeLuminance(c) < softLum && c !== stripe && contrastRatio(c, soft) >= 1.8);
  const line = pickColor(lineList, mixHex(soft, "#000000", 0.5));

  const whiskerList = strong.filter((c) => c !== body);
  const whisker = [...(whiskerList.length ? whiskerList : strong)].sort(
    (a, b) => relativeLuminance(b) - relativeLuminance(a)
  )[0];

  return { body, soft, accent, eye, pupil, highlight, blush, stripe, line, whisker };
}

// ————— 几何层：骨架坐标 → IR（等比缩放 + 居中；视口参数化供 combo 复用） —————

const ELLIPSE_SEGS = 48;

/**
 * 把一个骨架按等比缩放映射进视口（render 坐标系内的子矩形），返回 IR 指令（不含背景）。
 * viewport: { x, y, width, height }；skeleton-flat 传全画布视口，输出与 v1.0.0 逐字节一致。
 */
export function skeletonViewportIR(skeleton, colors, rng, jitter, viewport) {
  const { canvas } = skeleton;
  const s = Math.min(viewport.width / canvas.width, viewport.height / canvas.height);
  const ox = viewport.x + (viewport.width - canvas.width * s) / 2;
  const oy = viewport.y + (viewport.height - canvas.height * s) / 2;
  const X = (x) => round4(x * s + ox);
  const Y = (y) => round4(y * s + oy);

  const ir = [];

  for (const part of skeleton.parts) {
    if (part.shape) {
      // —— fill 部件 ——
      const fill = colors[part.role] ?? colors.accent;
      const opacity = part.role === "blush" ? 0.5 : undefined;
      const sh = part.shape;
      if (sh.type === "ellipse" && sh.rx === sh.ry) {
        ir.push({ op: "circle", cx: X(sh.cx), cy: Y(sh.cy), r: round4(sh.rx * s), fill, ...(opacity !== undefined ? { opacity } : {}) });
      } else if (sh.type === "ellipse") {
        const pts = [];
        for (let i = 0; i < ELLIPSE_SEGS; i++) {
          const th = (i / ELLIPSE_SEGS) * Math.PI * 2;
          pts.push({ x: X(sh.cx + sh.rx * Math.cos(th)), y: Y(sh.cy + sh.ry * Math.sin(th)) });
        }
        ir.push({ op: "polygon", points: pts, fill, ...(opacity !== undefined ? { opacity } : {}) });
      } else if (sh.type === "polygon") {
        ir.push({ op: "polygon", points: sh.points.map((p) => ({ x: X(p.x), y: Y(p.y) })), fill, ...(opacity !== undefined ? { opacity } : {}) });
      } else if (sh.type === "rect") {
        // P3a：轴对齐矩形 → 4 点 polygon（确定性角序：左上→右上→右下→左下）
        ir.push({
          op: "polygon",
          points: [
            { x: X(sh.x), y: Y(sh.y) },
            { x: X(sh.x + sh.w), y: Y(sh.y) },
            { x: X(sh.x + sh.w), y: Y(sh.y + sh.h) },
            { x: X(sh.x), y: Y(sh.y + sh.h) },
          ],
          fill,
          ...(opacity !== undefined ? { opacity } : {}),
        });
      } else if (sh.type === "path") {
        ir.push({
          op: "path",
          segments: sh.segments.map((seg) =>
            seg.c === "Q" ? { c: "Q", cx: X(seg.cx), cy: Y(seg.cy), x: X(seg.x), y: Y(seg.y) } : { c: seg.c, x: X(seg.x), y: Y(seg.y) }
          ),
          fill,
          closed: true,
          ...(opacity !== undefined ? { opacity } : {}),
        });
      }
    } else {
      // —— stroke 部件 ——
      const color = colors[part.role] ?? colors.accent;
      const width = Math.max(1, round4(part.width * s));
      const half = width / 2;
      const linecap = part.linecap ?? "round";
      // square 线帽在端点沿切线外延半宽，角点距端点 √2·half；按半宽夹取仍会出界。
      const capMargin = linecap === "square" ? half * Math.SQRT2 : half;
      const amp = part.role === "whisker" || part.role === "line" ? jitter * s : 0;
      const clampC = (v, min, max) => Math.min(max - capMargin - 0.6, Math.max(min + capMargin + 0.6, v));
      const segments = part.segments.map((seg) => {
        // 端点与 Q 控制点都要夹进"按描边半宽内缩"后的可绘区：骨架 schema 只保证坐标在
        // 画布内，贴边描边的半宽墨迹会越界。旧实现只在 jitter 角色（whisker/line）上夹，
        // body/stripe/soft 贴边就直接 G6 失败（随机合法骨架 300 例命中 22 例）。
        const jx = amp > 0 ? range(rng, -amp, amp) : 0;
        const jy = amp > 0 ? range(rng, -amp, amp) : 0;
        if (seg.c === "Q") {
          return {
            c: "Q",
            cx: clampC(X(seg.cx), viewport.x, viewport.x + viewport.width),
            cy: clampC(Y(seg.cy), viewport.y, viewport.y + viewport.height),
            x: clampC(X(seg.x) + jx, viewport.x, viewport.x + viewport.width),
            y: clampC(Y(seg.y) + jy, viewport.y, viewport.y + viewport.height),
          };
        }
        return {
          c: seg.c,
          x: clampC(X(seg.x) + jx, viewport.x, viewport.x + viewport.width),
          y: clampC(Y(seg.y) + jy, viewport.y, viewport.y + viewport.height),
        };
      });
      ir.push({
        op: "path",
        segments,
        stroke: color,
        stroke_width: width,
        linecap,
        linejoin: "round",
      });
    }
  }
  return ir;
}

export function generate(spec, render) {
  const { seed, params } = spec;
  const { skeleton, palette: paletteName, jitter } = params;
  const pal = getPalette(paletteName);
  const rng = mulberry32(seed);
  const colors = assignColors(rng, pal);
  const ir = [backgroundRect(pal.background, render.width, render.height)];
  ir.push(...skeletonViewportIR(skeleton, colors, rng, jitter, { x: 0, y: 0, width: render.width, height: render.height }));
  return ir;
}

export { validateSkeleton };
