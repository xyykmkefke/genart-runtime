/**
 * hash.js 正确性测试：NIST 标准向量 + 与 node:crypto 长输入对照。
 * 作品包指纹全靠这个实现，错了整条 G2 链路失效——必须严格验证。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { sha256Hex } from "../src/hash.js";

test("NIST 标准向量", () => {
  assert.equal(sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(
    sha256Hex("The quick brown fox jumps over the lazy dog"),
    "d7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592"
  );
});

test("块边界：55/56/63/64/65 字节输入与 node:crypto 一致", () => {
  for (const len of [55, 56, 63, 64, 65, 128, 1000]) {
    const input = "x".repeat(len);
    const expected = createHash("sha256").update(input).digest("hex");
    assert.equal(sha256Hex(input), expected, `len=${len}`);
  }
});

test("多字节 UTF-8（中文指纹场景）与 node:crypto 一致", () => {
  const input = "作品包指纹：genart/1 确定性生成艺术 🎨";
  const expected = createHash("sha256").update(input, "utf8").digest("hex");
  assert.equal(sha256Hex(input), expected);
});

test("随机长输入（1 万字符）与 node:crypto 一致", () => {
  let input = "";
  let s = 12345;
  for (let i = 0; i < 10000; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    input += String.fromCharCode(32 + (s % 95));
  }
  const expected = createHash("sha256").update(input).digest("hex");
  assert.equal(sha256Hex(input), expected);
});
