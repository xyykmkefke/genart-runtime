import { test } from "node:test";
import assert from "node:assert/strict";
import { mulberry32, intRange, pick } from "../src/prng.js";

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
