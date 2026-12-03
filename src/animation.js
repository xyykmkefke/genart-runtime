/**
 * 动画运行时：作品包 → 帧相位 t → IR。
 *
 * 组合矩阵（spec/genart-animation-spec.md §4）：
 * - 包带 animation：算法必须有 generateFrame，按 t ∈ [0,1) 采样；
 * - 包不带 animation：走静态 generate。
 *
 * t 归一到 [0,1)（负数/越界相位折叠回循环域），调用方无需自行取模。
 */
import { getAlgorithm } from "./algorithms/index.js";
import { validateIR } from "./ir.js";

/**
 * 渲染一帧：返回该帧的 IR（校验后）。
 * @param {object} pack 作品包
 * @param {number} t 循环相位（任意实数，自动归一到 [0,1)）；静态包忽略
 * @param {{width:number,height:number}} render 逻辑尺寸（默认 pack.render）
 */
export function renderFrame(pack, t, render = pack?.render) {
  // 包可能来自手改 .art.json：残缺字段必须报「哪个字段不对」，而不是让 generate
  // 解构 undefined 抛 TypeError、或把 params 缺省一路带到调色板查找才报错。
  if (!pack || typeof pack !== "object") {
    throw new Error("renderFrame: pack 必须是对象");
  }
  if (!pack.algorithm || typeof pack.algorithm.id !== "string") {
    throw new Error("renderFrame: 缺少 algorithm.id");
  }
  if (!pack.params || typeof pack.params !== "object" || Array.isArray(pack.params)) {
    throw new Error("renderFrame: pack.params 必须是对象");
  }
  if (!render || typeof render !== "object" || !Number.isInteger(render.width) || !Number.isInteger(render.height) || render.width <= 0 || render.height <= 0) {
    throw new Error(`renderFrame: render 必须是 {width,height} 正整数，收到 ${JSON.stringify(render)}`);
  }
  const algo = getAlgorithm(pack.algorithm.id);
  if (pack.animation !== undefined) {
    if (typeof algo.generateFrame !== "function") {
      throw new Error(`算法 "${pack.algorithm.id}" 未实现 generateFrame，无法渲染动画包`);
    }
    // 先验相位：NaN/Infinity 取模后仍是 NaN，会让 generateFrame 产出 NaN 坐标，
    // 最终只在 validateIR 报「指令 #0 cx 不是有限数」——错误指向 IR 而非调用参数。
    if (!Number.isFinite(t)) {
      throw new Error(`renderFrame 的相位 t 必须是有限数，收到 ${JSON.stringify(t)}`);
    }
    const tt = ((t % 1) + 1) % 1;
    const ir = algo.generateFrame(pack, tt, render);
    validateIR(ir, render);
    return ir;
  }
  const ir = algo.generate(pack, render);
  validateIR(ir, render);
  return ir;
}
