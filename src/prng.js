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
  // 确定性契约要求 seed 是 32 位无符号整数：1.5/"42"/-1/2³² 都会被 >>>0 静默截断，
  // 声明的 seed 与实际随机流不一致（G2/G3 都察觉不到）。
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new Error(`mulberry32: seed 必须是 [0, 4294967295] 内的整数，收到 ${JSON.stringify(seed)}`);
  }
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
  // 区间写反/传 NaN 会静默产出反向区间或 NaN；这里直接报错，别把错误带到画面里。
  if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) {
    throw new Error(`range: min/max 必须是有限数且 min<=max，收到 ${JSON.stringify({ min, max })}`);
  }
  return min + rng() * (max - min);
}

/** [min, max) 区间随机整数。 */
export function intRange(rng, min, max) {
  if (!Number.isInteger(min) || !Number.isInteger(max) || min >= max) {
    throw new Error(`intRange: min/max 必须是整数且 min<max，收到 ${JSON.stringify({ min, max })}`);
  }
  return Math.floor(range(rng, min, max));
}

/** 从数组中等概率取一个元素。 */
export function pick(rng, arr) {
  if (!Array.isArray(arr) || arr.length === 0) {
    throw new Error("pick: 数组必须是非空数组");
  }
  return arr[Math.floor(rng() * arr.length)];
}
