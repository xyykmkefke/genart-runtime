/**
 * WebGL 渲染器测试：几何原语正确性 + 与 SVG/Canvas 跨渲染一致性（近似口径）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { triangulate, downsample2x, renderWebGL, disposeGLContext } from "../src/renderers/webgl.js";
import { checkContrast } from "../src/gates.js";

/**
 * 最小 WebGL 桩：只实现 renderWebGL 用到的 API，记录每次 drawArrays 的顶点数与
 * 上传的顶点缓冲。headless-gl 在 Windows dev 机不可用（ERR_DLOPEN_FAILED），
 * 但"填充/描边各画一遍"的调度语义无需真实 GPU 就能断言。
 */
function fakeGL({ failCompile = false, throwOnDraw = false } = {}) {
  const draws = [];
  const deleted = { shader: 0, program: 0, buffer: 0 };
  let lastVerts = null;
  const gl = {
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    LINK_STATUS: 3,
    COMPILE_STATUS: 4,
    ARRAY_BUFFER: 5,
    STATIC_DRAW: 6,
    TRIANGLES: 7,
    FLOAT: 8,
    COLOR_BUFFER_BIT: 9,
    STENCIL_BUFFER_BIT: 10,
    STENCIL_TEST: 11,
    ALWAYS: 12,
    EQUAL: 13,
    KEEP: 14,
    REPLACE: 15,
    SRC_ALPHA: 16,
    ONE_MINUS_SRC_ALPHA: 17,
    createShader: () => ({}),
    shaderSource() {},
    compileShader() {},
    getShaderParameter: () => !failCompile,
    getShaderInfoLog: () => "",
    createProgram: () => ({}),
    attachShader() {},
    linkProgram() {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => "",
    useProgram() {},
    createBuffer: () => ({}),
    bindBuffer() {},
    getAttribLocation: () => 0,
    enableVertexAttribArray() {},
    viewport() {},
    enable() {},
    disable() {},
    blendFunc() {},
    colorMask() {},
    stencilFunc() {},
    stencilOp() {},
    clearStencil() {},
    clear() {},
    bufferData(_target, verts) {
      lastVerts = verts;
    },
    vertexAttribPointer() {},
    drawArrays(_mode, _first, count) {
      if (throwOnDraw) throw new Error("boom");
      draws.push({ count, verts: lastVerts });
    },
    readPixels(_x, _y, _w, _h, _f, _t, out) {
      out.fill(0);
    },
    deleteShader() {
      deleted.shader++;
    },
    deleteProgram() {
      deleted.program++;
    },
    deleteBuffer() {
      deleted.buffer++;
    },
  };
  return { gl, draws, deleted };
}

const SQUARE = [{ x: 1, y: 1 }, { x: 9, y: 1 }, { x: 9, y: 9 }, { x: 1, y: 9 }];

test("WebGL 上色契约：polygon stroke-only 走描边两遍法，不被画成实心填充", () => {
  const { gl, draws } = fakeGL();
  renderWebGL(
    [{ op: "polygon", points: SQUARE, stroke: "#5aa9e6", stroke_width: 2 }],
    { gl, width: 10, height: 10 },
    { width: 10, height: 10 }
  );
  // 回归：旧实现把 polygon 无 fill 的指令按 fill 分支三角化（单次 draw，6 顶点），
  // 描边被吞成实心。正确语义是掩码 + 全屏合成两次 draw。
  assert.equal(draws.length, 2, `描边应两遍绘制，实际 ${draws.length}`);
  assert.ok(draws[0].count > 6, `描边几何顶点数应多于一个四边形三角化: ${draws[0].count}`);
});

test("WebGL 上色契约：fill+stroke 同一指令两者都画", () => {
  const { gl, draws } = fakeGL();
  renderWebGL(
    [{ op: "polygon", points: SQUARE, fill: "#101418", stroke: "#5aa9e6", stroke_width: 2 }],
    { gl, width: 10, height: 10 },
    { width: 10, height: 10 }
  );
  // 1 次填充 + 2 次描边（掩码 + 合成）
  assert.equal(draws.length, 3, `fill+stroke 应绘制三次，实际 ${draws.length}`);
});

test("WebGL 上色契约：fill-only 指令保持单次绘制（不回归）", () => {
  const { gl, draws } = fakeGL();
  renderWebGL(
    [{ op: "polygon", points: SQUARE, fill: "#101418" }],
    { gl, width: 10, height: 10 },
    { width: 10, height: 10 }
  );
  assert.equal(draws.length, 1);
  assert.equal(draws[0].count, 6);
});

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

test("renderWebGL 输入校验：缺 ctx/render 报明确错误而非 TypeError", () => {
  // 回归：缺 render → destructure width of render；缺 ctx → destructure gl of ctx。
  const ir = [{ op: "circle", cx: 5, cy: 5, r: 2, fill: "#101010" }];
  assert.throws(() => renderWebGL(ir, undefined, { width: 10, height: 10 }), /renderWebGL.*ctx/);
  const { gl } = fakeGL();
  assert.throws(() => renderWebGL(ir, { gl, width: 10, height: 10 }, undefined), /renderWebGL.*render/);
  assert.throws(() => renderWebGL(ir, { gl, width: 10, height: 10 }, { width: 0, height: 10 }), /renderWebGL.*render/);
  assert.throws(() => renderWebGL(ir, { gl, width: 10, height: 10 }, null), /renderWebGL.*render 必须是/);
  // 容器/元素入参：null/undefined/对象必须报字段错误而非裸 TypeError。
  for (const bad of [null, undefined, {}, "x"]) {
    assert.throws(() => renderWebGL(bad, { gl, width: 10, height: 10 }, { width: 10, height: 10 }), /renderWebGL.*ir 必须是指令数组/);
  }
  assert.throws(() => renderWebGL([null], { gl, width: 10, height: 10 }, { width: 10, height: 10 }), /renderWebGL.*指令必须是对象/);
  // 未知 op 与 SVG/Canvas 同口径抛错（旧实现静默渲染空白）。
  assert.throws(() => renderWebGL([{ op: "nope" }], { gl, width: 10, height: 10 }, { width: 10, height: 10 }), /不支持的 op: nope/);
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

test("renderWebGL 资源生命周期：调用结束释放 shader/program/buffer", () => {
  // 回归：旧实现每次调用都新建 2 个 shader + program + buffer 且从不删除，
  // 同一上下文重复渲染会持续累积驱动侧对象。
  const { gl, deleted } = fakeGL();
  renderWebGL([{ op: "circle", cx: 5, cy: 5, r: 2, fill: "#101010" }], { gl, width: 10, height: 10 }, { width: 10, height: 10 });
  assert.deepEqual(deleted, { shader: 2, program: 1, buffer: 1 });
});

test("disposeGLContext：headless-gl 扩展存在时销毁，浏览器/缺省安全返回 false", () => {
  // 回归：verify 每包新建一个 GL 上下文且不销毁，34 个包在 CI 中累积显存/内存。
  let destroyed = 0;
  assert.equal(disposeGLContext({ gl: { getExtension: (n) => (n === "STACKGL_destroy_context" ? { destroy() { destroyed++; } } : null) } }), true);
  assert.equal(destroyed, 1);
  assert.equal(disposeGLContext({ gl: { getExtension: () => null } }), false);
  assert.equal(disposeGLContext(undefined), false);
});

test("compile 失败时也释放该 shader", () => {
  // 回归：compile() 只在成功路径返回，失败直接 throw 会让已创建的 shader 泄漏。
  const { gl, deleted } = fakeGL({ failCompile: true });
  assert.throws(
    () => renderWebGL([{ op: "circle", cx: 5, cy: 5, r: 2, fill: "#101010" }], { gl, width: 10, height: 10 }, { width: 10, height: 10 }),
    /shader 编译失败/
  );
  assert.equal(deleted.shader, 1);
  assert.equal(deleted.program, 0);
  assert.equal(deleted.buffer, 0);
});

test("绘制抛错时仍释放全部资源（异常路径不泄漏）", () => {
  // 回归：删除逻辑原先只在函数末尾，drawArrays 抛错就全部跳过。
  const { gl, deleted } = fakeGL({ throwOnDraw: true });
  assert.throws(
    () => renderWebGL([{ op: "circle", cx: 5, cy: 5, r: 2, fill: "#101010" }], { gl, width: 10, height: 10 }, { width: 10, height: 10 }),
    /boom/
  );
  assert.deepEqual(deleted, { shader: 2, program: 1, buffer: 1 });
});
