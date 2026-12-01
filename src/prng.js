/**
 * 确定性 PRNG —— mulberry32。
 *
 * 确定性契约：
 * - 所有随机性必须来自这里派生的 PRNG 实例，禁止 Math.random()；
 * - 禁止依赖 Date / performance.now() / 设备 DPI / 字体环境；
 * - 同 seed 的两次实例化，随机序列完全一致（有测试保障）。
 */

/**
 * 创建一个 mulberry32 PRNG。
 * @param {number} seed 32 位无符号整数种子
 * @returns {() => number} 返回 [0, 1) 的浮点数
 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 可复现性助手：从父 PRNG 派生独立子流（避免多用途共用一个流导致顺序耦合）。 */
export function deriveChild(parent, label) {
  // 用父流的两个随机数做子种子；label 仅用于人类调试注释，不参与计算。
  const s = (Math.floor(parent() * 0xffffffff) ^ Math.floor(parent() * 0x9e3779b9)) >>> 0;
  return mulberry32(s);
}

/** [min, max) 区间随机浮点。 */
export function range(rng, min, max) {
  return min + rng() * (max - min);
}

/** [min, max) 区间随机整数。 */
export function intRange(rng, min, max) {
  return Math.floor(range(rng, min, max));
}

/** 从数组中等概率取一个元素。 */
export function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}
