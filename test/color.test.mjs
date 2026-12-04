import { test } from "node:test";
import assert from "node:assert/strict";

import { mixHex, rgbToHex } from "../src/palette.js";
import { relativeLuminance, contrastRatio } from "../src/gates.js";

test("mixHex/rgbToHex 拒绝非有限输入，合法输入行为不变", () => {
  // 回归：mixHex(t=NaN) 曾产出 "#NaNNaNNaN"、t=Infinity 静默夹到端点；
  // rgbToHex([NaN,0,0]) 曾产出 "#NaN0000"。
  for (const t of [NaN, Infinity, -Infinity, "0.5", undefined]) {
    assert.throws(() => mixHex("#101418", "#ffffff", t), /mixHex/, `t=${String(t)}`);
  }
  assert.equal(mixHex("#000000", "#ffffff", 0.5), "#808080");
  assert.throws(() => rgbToHex([NaN, 0, 0]), /rgbToHex/);
  assert.throws(() => rgbToHex([0, Infinity, 0]), /rgbToHex/);
  // 越界通道仍按原行为夹到 0–255
  assert.equal(rgbToHex([300, -5, 10]), "#ff000a");
});

test("relativeLuminance/contrastRatio 拒绝非法 hex，不再静默 NaN", () => {
  for (const hex of ["#zzzzzz", "#fff", "red", "#10141g", undefined]) {
    assert.throws(() => relativeLuminance(hex), /relativeLuminance/, `hex=${String(hex)}`);
  }
  assert.throws(() => contrastRatio("#fff", "#000000"), /relativeLuminance/);
  // 合法值基准不变
  assert.equal(contrastRatio("#000000", "#ffffff").toFixed(2), "21.00");
  assert.ok(relativeLuminance("#ffffff") > relativeLuminance("#000000"));
});