import { test } from "node:test";
import assert from "node:assert/strict";
import { mulberry32, range, intRange, pick } from "../src/prng.js";

test("同 seed 的 PRNG 序列完全一致（确定性契约）", () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  for (let i = 0; i < 1000; i++) {
    assert.equal(a(), b());
  }
});

test("不同 seed 的序列不同", () => {
  const a = mulberry32(1);
  const b = mulberry32(2);
  const seqA = Array.from({ length: 10 }, () => a());
  const seqB = Array.from({ length: 10 }, () => b());
  assert.notDeepEqual(seqA, seqB);
});

test("PRNG 输出落在 [0,1)", () => {
  const rng = mulberry32(0);
  for (let i = 0; i < 10000; i++) {
    const v = rng();
    assert.ok(v >= 0 && v < 1);
  }
});

test("intRange 返回界内整数", () => {
  const rng = mulberry32(7);
  for (let i = 0; i < 500; i++) {
    const v = intRange(rng, 3, 16);
    assert.ok(Number.isInteger(v) && v >= 3 && v < 16);
  }
});

test("pick 只取数组元素", () => {
  const rng = mulberry32(9);
  const arr = ["a", "b", "c"];
  for (let i = 0; i < 100; i++) {
    assert.ok(arr.includes(pick(rng, arr)));
  }
});

test("mulberry32 seed 校验：非整数/越界报错而不是静默截断", () => {
  // 回归：1.5→1、\"42\"→42、-1→4294967295、2³²→0 都被 >>>0 静默改写，
  // 声明的 seed 与实际随机流不一致。
  for (const seed of [1.5, -1, 2 ** 32, "42", NaN, null]) {
    assert.throws(() => mulberry32(seed), /seed/, `seed=${JSON.stringify(seed)}`);
  }
  assert.doesNotThrow(() => mulberry32(0));
  assert.doesNotThrow(() => mulberry32(0xffffffff));
});

test("range/intRange/pick 输入校验：反向区间、NaN、空数组报错", () => {
  const rng = mulberry32(1);
  assert.throws(() => range(rng, 10, 5), /range/);
  assert.throws(() => range(rng, NaN, 1), /range/);
  assert.throws(() => intRange(rng, 1.5, 3), /intRange/);
  assert.throws(() => intRange(rng, 5, 5), /intRange/);
  assert.throws(() => pick(rng, []), /pick/);
  assert.throws(() => pick(rng, null), /pick/);
  // 合法调用仍然工作（range 允许 min===max 的常数区间）
  assert.equal(range(mulberry32(1), 3, 3), 3);
  assert.ok(intRange(mulberry32(1), 3, 16) >= 3);
  assert.ok(["a"].includes(pick(mulberry32(1), ["a"])));
});
