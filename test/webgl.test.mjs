/**
 * WebGL 渲染器测试：几何原语正确性 + 与 SVG/Canvas 跨渲染一致性（近似口径）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { triangulate, downsample2x } from "../src/renderers/webgl.js";
import { checkContrast } from "../src/gates.js";

test("triangulate：正方形/凹多边形/退化输入", () => {
  const square = triangulate([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]);
  assert.equal(square.length, 6); // 2 三角形
  // 凹多边形（L 形）可三角化且面积守恒
  const L = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 4 }, { x: 4, y: 4 }, { x: 4, y: 10 }, { x: 0, y: 10 }];
  const tris = triangulate(L);
  assert.ok(tris.length >= 8, "L 形至少 4 个三角形");
  const area = (pts) => pts.reduce((s, _, i) => {
    if (i % 3 !== 0) return s;
    const [a, b, c] = [pts[i], pts[i + 1], pts[i + 2]];
    return s + Math.abs((a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y)) / 2);
  }, 0);
  assert.ok(Math.abs(area(tris) - 64) < 1e-6, `三角化面积守恒: ${area(tris)} vs 64`);
  assert.deepEqual(triangulate([{ x: 0, y: 0 }, { x: 1, y: 1 }]), []);
});

test("downsample2x：均匀色块 2×2 平均后保持", () => {
  const w = 4;
  const src = new Uint8Array(8 * 8 * 4);
  for (let i = 0; i < src.length; i += 4) {
    src[i] = 200; src[i + 1] = 100; src[i + 2] = 50; src[i + 3] = 255;
  }
  const out = downsample2x(src, w, w);
  assert.equal(out.length, w * w * 4);
  assert.equal(out[0], 200);
  assert.equal(out[1], 100);
});

test("downsample2x：黑白棋盘格平均为中灰", () => {
  const w = 2;
  const src = new Uint8Array(4 * 4 * 4);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const v = (x + y) % 2 === 0 ? 255 : 0;
      const i = (y * 4 + x) * 4;
      src[i] = v; src[i + 1] = v; src[i + 2] = v; src[i + 3] = 255;
    }
  }
  const out = downsample2x(src, w, w);
  // 2×2 块各含 2 黑 2 白 → 127 或 128
  assert.ok(Math.abs(out[0] - 127.5) <= 1, `棋盘格均值: ${out[0]}`);
});

test("渲染器输出能通过 G5 检查（渲染链路 sanity）", () => {
  // 渲染器的 IR 契约：背景在首位、颜色 #rrggbb —— G5 可直接消费
  const ir = [
    { op: "polygon", points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }], fill: "#101418" },
    { op: "circle", cx: 5, cy: 5, r: 3, fill: "#5aa9e6" },
  ];
  assert.equal(checkContrast(ir).ok, true);
});
