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
export function renderFrame(pack, t, render = pack.render) {
  const algo = getAlgorithm(pack.algorithm.id);
  if (pack.animation !== undefined) {
    if (typeof algo.generateFrame !== "function") {
      throw new Error(`算法 "${pack.algorithm.id}" 未实现 generateFrame，无法渲染动画包`);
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
