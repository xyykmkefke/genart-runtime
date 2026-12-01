/**
 * skeleton-combo —— 骨架多主体插画算法（「可验证文生图」P3b）。
 *
 * 分工契约：params.skeletons 接收骨架**数组**（2–4 个单主体骨架），按 layout 排布
 * （row=左右并排 / column=上下排列）；每个主体在自己的子视口内走 skeleton-flat 的
 * 全部风格化规则（对比度选色 / pupil-blush-line 相对约束 / whisker 抖动），复用其几何映射。
 *
 * - 单主体契约不动：skeleton-flat 仍只收一个骨架，组合关系只存在于本算法；
 * - 旧包指纹零影响：本算法是新 id，不改变 skeleton-flat 的 params/输出；
 * - 每主体独立子随机流（seed ⊕ 黄金比常数 × 序位）：主体的「外衣」只依赖
 *   seed 与序位，增删后续主体不串扰前面主体的配色（可单独重摇某个位置）；
 * - 子视口宽 = (画布宽 - gap×(n-1)) / n，全高；主体在子视口内等比缩放居中；
 * - 抖动 clamp 以子视口为界（不越过分隔线钻进邻主体）。
 */
import { mulberry32 } from "../prng.js";
import { getPalette, PALETTES } from "../palette.js";
import { validateSkeleton, SKELETON_SCHEMA_VERSION } from "../skeleton.js";
import { backgroundRect } from "./util.js";
import { assignColors, skeletonViewportIR } from "./skeleton-flat.js";

export const ALGORITHM = {
  id: "skeleton-combo",
  version: "1.0.0",
  name: "骨架多主体插画",
  schema: SKELETON_SCHEMA_VERSION,
};

export const PARAMS_SCHEMA = {
  skeletons: { type: "array", description: "骨架数组（skeleton/1 × 2–4，按 layout 排布）" },
  palette: { type: "enum", options: Object.keys(PALETTES), default: "dorian" },
  layout: { type: "enum", options: ["row", "column"], default: "row", description: "row=左右并排，column=上下排列" },
  gap: { type: "number", min: 0, max: 200, default: 32, description: "主体间分隔宽度（渲染像素）" },
  jitter: { type: "number", min: 0, max: 8, default: 2, description: "whisker/line 细节线抖动幅度（骨架像素）" },
};

export function validateParams(params = {}) {
  const unknown = Object.keys(params).filter((k) => !["skeletons", "palette", "layout", "gap", "jitter"].includes(k));
  if (unknown.length > 0) throw new Error(`skeleton-combo 存在未定义的参数: ${unknown.join(", ")}`);
  if (!Array.isArray(params.skeletons) || params.skeletons.length < 2 || params.skeletons.length > 4) {
    throw new Error("skeleton-combo 必须提供 2–4 个骨架（params.skeletons 数组）");
  }
  const clean = {
    skeletons: params.skeletons.map((sk, i) => {
      try {
        return validateSkeleton(sk);
      } catch (e) {
        throw new Error(`skeletons[${i}] 校验失败: ${e.message}`);
      }
    }),
    palette: params.palette ?? PARAMS_SCHEMA.palette.default,
    layout: params.layout ?? PARAMS_SCHEMA.layout.default,
    gap: params.gap ?? PARAMS_SCHEMA.gap.default,
    jitter: params.jitter ?? PARAMS_SCHEMA.jitter.default,
  };
  if (clean.layout !== "row" && clean.layout !== "column") {
    throw new Error(`layout 只支持 row/column，收到 ${JSON.stringify(clean.layout)}`);
  }
  if (typeof clean.palette !== "string" || !PALETTES[clean.palette]) {
    throw new Error(`未知调色板 ${JSON.stringify(clean.palette)}`);
  }
  if (typeof clean.gap !== "number" || !Number.isFinite(clean.gap) || clean.gap < 0 || clean.gap > 200) {
    throw new Error(`gap 必须在 [0, 200]，收到 ${clean.gap}`);
  }
  if (typeof clean.jitter !== "number" || !Number.isFinite(clean.jitter) || clean.jitter < 0 || clean.jitter > 8) {
    throw new Error(`jitter 必须在 [0, 8]，收到 ${clean.jitter}`);
  }
  return clean;
}

export function generate(spec, render) {
  const { seed, params } = spec;
  const { skeletons, palette: paletteName, layout, gap, jitter } = params;
  const pal = getPalette(paletteName);
  const ir = [backgroundRect(pal.background, render.width, render.height)];
  const n = skeletons.length;
  // row: 沿 x 轴切子视口（全高）；column: 沿 y 轴切（全宽）。余结构与选色逻辑两向一致。
  const sliceSize = layout === "row" ? render.width : render.height;
  const cell = (sliceSize - gap * (n - 1)) / n;
  // 守卫：画布太小或 gap 太大时 cell 为负/为零——负视口会让 skeletonViewportIR
  // 产出错误几何而非报错，必须在入口拒绝（该参数组合本来画不下 n 个主体）。
  if (!(cell > 0)) {
    throw new Error(
      `skeleton-combo: ${n} 个主体放不下——${layout} 向可用 ${sliceSize}px，gap ${gap}px 需要 n*(cell)+${n - 1}*gap，cell=${cell.toFixed(1)}≤0（建议减小 gap 或增大画布）`
    );
  }
  for (let i = 0; i < n; i++) {
    const rng = mulberry32((seed ^ Math.imul(0x9e3779b9, i + 1)) >>> 0);
    const colors = assignColors(rng, pal);
    const off = i * (cell + gap);
    ir.push(
      ...skeletonViewportIR(
        skeletons[i],
        colors,
        rng,
        pal,
        jitter,
        layout === "row"
          ? { x: off, y: 0, width: cell, height: render.height }
          : { x: 0, y: off, width: render.width, height: cell }
      )
    );
  }
  return ir;
}

export { validateSkeleton };
