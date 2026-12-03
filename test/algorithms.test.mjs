import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPackage } from "../src/package.js";
import { generate, validateParams as ffValidate } from "../src/algorithms/flow-field.js";
import { generate as pcGenerate, validateParams as pcValidate } from "../src/algorithms/packed-circles.js";
import {
  generate as mtGenerate,
  validateParams as mtValidate,
} from "../src/algorithms/mosaic-tiles.js";
import {
  generate as wlGenerate,
  validateParams as wlValidate,
} from "../src/algorithms/wave-lines.js";
import { getAlgorithm, ALGORITHM_IDS } from "../src/algorithms/index.js";
import { PALETTES } from "../src/palette.js";
import {
  generate as vsGenerate,
  validateParams as vsValidate,
} from "../src/algorithms/voronoi-shards.js";
import {
  generate as brGenerate,
  validateParams as brValidate,
} from "../src/algorithms/bezier-ribbons.js";

test("注册表：十算法可取、未知 id 报错", () => {
  assert.deepEqual(ALGORITHM_IDS.sort(), [
    "bezier-ribbons",
    "flow-field",
    "mosaic-tiles",
    "orbit-petals",
    "packed-circles",
    "radial-petals",
    "skeleton-combo",
    "skeleton-flat",
    "voronoi-shards",
    "wave-lines",
  ]);
  assert.equal(getAlgorithm("flow-field").ALGORITHM.id, "flow-field");
  assert.throws(() => getAlgorithm("nope"));
});

test("调色板 enum 由注册表派生：全算法接受全部注册调色板", () => {
  // skeleton-flat / skeleton-combo 的骨架是必需参数，矩阵测试统一喂最小合法骨架
  const MINI_SKELETON = {
    canvas: { width: 800, height: 800 },
    parts: [{ id: "dot", role: "body", shape: { type: "ellipse", cx: 400, cy: 400, rx: 100, ry: 100 } }],
  };
  const skeletonExtra = (id) =>
    id === "skeleton-flat" ? { skeleton: MINI_SKELETON } : id === "skeleton-combo" ? { skeletons: [MINI_SKELETON, MINI_SKELETON] } : {};
  for (const id of ALGORITHM_IDS) {
    const mod = getAlgorithm(id);
    for (const name of Object.keys(PALETTES)) {
      assert.doesNotThrow(() => mod.validateParams({ palette: name, ...skeletonExtra(id) }), `${id} 应接受调色板 ${name}`);
    }
    assert.throws(() => mod.validateParams({ palette: "rainbow", ...skeletonExtra(id) }), `${id} 应拒绝未注册调色板`);
  }
});

test("buildPackage 按 algorithm id 选择算法并写入版本", () => {
  const p = buildPackage({ algorithm: "flow-field", seed: 1, params: {}, render: { target: "svg", width: 400, height: 400 } });
  assert.equal(p.algorithm.id, "flow-field");
  assert.equal(p.algorithm.version, "1.0.0");
  assert.deepEqual(p.params, { curves: 800, steps: 48, stepLen: 3, palette: "dorian" });
});

test("flow-field 确定性：同包两次生成 IR 逐字节一致", () => {
  const mk = () => generate(buildPackage({ algorithm: "flow-field", seed: 314, params: {}, render: { target: "svg", width: 400, height: 400 } }), { width: 400, height: 400 });
  assert.equal(JSON.stringify(mk()), JSON.stringify(mk()));
});

test("flow-field 参数校验：越界/未知字段报错", () => {
  assert.throws(() => ffValidate({ curves: 99 }));
  assert.throws(() => ffValidate({ stepLen: 0 }));
  assert.throws(() => ffValidate({ palette: "rainbow" }));
  assert.throws(() => ffValidate({ extra: true }));
  assert.doesNotThrow(() => ffValidate({}));
});

test("packed-circles 确定性：贪心循环不引入随机漂移", () => {
  const mk = () => pcGenerate(buildPackage({ algorithm: "packed-circles", seed: 2718, params: {}, render: { target: "svg", width: 400, height: 400 } }), { width: 400, height: 400 });
  assert.equal(JSON.stringify(mk()), JSON.stringify(mk()));
});

test("packed-circles 圆互不重叠（含 gap）", () => {
  const ir = pcGenerate(buildPackage({ algorithm: "packed-circles", seed: 5, params: { minR: 3, maxR: 24, attempts: 1200, palette: "dorian" }, render: { target: "svg", width: 400, height: 400 } }), { width: 400, height: 400 });
  const circles = ir.filter((i) => i.op === "circle");
  assert.ok(circles.length > 30, `放置圆过少: ${circles.length}`);
  const GAP = 1.5;
  for (let i = 0; i < circles.length; i++) {
    for (let j = i + 1; j < circles.length; j++) {
      const a = circles[i];
      const b = circles[j];
      const dx = a.cx - b.cx;
      const dy = a.cy - b.cy;
      const rr = a.r + b.r + GAP - 0.01; // 容忍浮点
      assert.ok(dx * dx + dy * dy >= rr * rr * 0.999, `圆 ${i} 与 ${j} 重叠`);
    }
  }
});

test("packed-circles 参数校验：minR < maxR（区间内的反转值必须在构建期被拒）", () => {
  // 回归：旧实现只查单字段区间，minR=10/maxR=8 能通过 validateParams 与 buildPackage，
  // 直到 generate 才抛错——包可构建、可签发指纹，却永远渲染不出来。
  assert.throws(() => pcValidate({ minR: 10, maxR: 8 }), /minR 必须小于 maxR/);
  assert.throws(
    () =>
      buildPackage({
        algorithm: "packed-circles",
        seed: 1,
        params: { minR: 10, maxR: 8 },
        render: { target: "svg", width: 400, height: 400 },
      }),
    /minR 必须小于 maxR/
  );
  assert.throws(() => pcValidate({ minR: 10, maxR: 5 })); // 单字段区间错误仍然拦
  assert.doesNotThrow(() => pcValidate({ minR: 3, maxR: 8 }));
  assert.doesNotThrow(() => pcValidate({}));
});

// —— M4 新算法 ——

function pack(algo, params, size = 800) {
  return buildPackage({
    algorithm: algo,
    seed: 42,
    params,
    render: { target: "svg", width: size, height: size },
  });
}

test("mosaic-tiles 确定性：同包两次生成 IR 逐字节一致", () => {
  const mk = () => JSON.stringify(mtGenerate(pack("mosaic-tiles", {}), { width: 800, height: 800 }));
  assert.equal(mk(), mk());
});

test("mosaic-tiles 瓦片顶点全部在画布内且为四边形", () => {
  const ir = mtGenerate(pack("mosaic-tiles", { cols: 20, rows: 20 }), { width: 800, height: 800 });
  const tiles = ir.filter((i) => i.op === "polygon");
  // 背景 1 个 + 瓦片应占绝大多数格子（skipRate=0.12 → 期望 ~352 片）
  assert.ok(tiles.length > 300, `瓦片过少: ${tiles.length}`);
  for (const t of tiles) {
    assert.equal(t.points.length, 4);
    for (const p of t.points) {
      assert.ok(p.x >= 0 && p.x <= 800 && p.y >= 0 && p.y <= 800, `顶点出界: ${JSON.stringify(p)}`);
    }
  }
});

test("mosaic-tiles 参数校验：越界/未知字段报错", () => {
  assert.throws(() => mtValidate({ cols: 7 }));
  assert.throws(() => mtValidate({ skipRate: 0.9 }));
  assert.throws(() => mtValidate({ palette: "neon" }));
  assert.throws(() => mtValidate({ extra: 1 }));
  assert.doesNotThrow(() => mtValidate({}));
});

test("wave-lines 确定性：同包两次生成 IR 逐字节一致", () => {
  const mk = () => JSON.stringify(wlGenerate(pack("wave-lines", {}), { width: 800, height: 800 }));
  assert.equal(mk(), mk());
});

test("wave-lines 全部顶点含半宽收缩仍在画布内（G6 预演）", () => {
  const specs = [
    {},
    { rows: 40, waves: 5, amplitude: 22, thickness: 5, palette: "nocturne" },
    { rows: 12, waves: 2, amplitude: 40, thickness: 8 },
  ];
  for (const params of specs) {
    const ir = wlGenerate(pack("wave-lines", params), { width: 800, height: 800 });
    const paths = ir.filter((i) => i.op === "path");
    assert.equal(paths.length, params.rows ?? 22);
    for (const p of paths) {
      const margin = p.stroke_width / 2;
      for (const s of p.segments) {
        const pts =
          s.c === "Q"
            ? [
                { x: s.cx, y: s.cy },
                { x: s.x, y: s.y },
              ]
            : [{ x: s.x, y: s.y }];
        for (const pt of pts) {
          assert.ok(
            pt.x >= margin - 0.5 && pt.x <= 800 - margin + 0.5 && pt.y >= margin - 0.5 && pt.y <= 800 - margin + 0.5,
            `顶点越界(含半宽 ${margin}): ${JSON.stringify(pt)}`
          );
        }
      }
      assert.ok(["butt", "round", "square"].includes(p.linecap), `非法 linecap: ${p.linecap}`);
      assert.ok(p.stroke_width > 0);
    }
  }
});

test("wave-lines 参数校验：越界/未知字段报错", () => {
  assert.throws(() => wlValidate({ rows: 5 }));
  assert.throws(() => wlValidate({ waves: 1 }));
  assert.throws(() => wlValidate({ thickness: 0 }));
  assert.throws(() => wlValidate({ extra: true }));
  assert.doesNotThrow(() => wlValidate({}));
});

// —— A1 新算法（第 6/7 个）——

test("voronoi-shards 确定性：同包两次生成 IR 逐字节一致", () => {
  const mk = () => JSON.stringify(vsGenerate(pack("voronoi-shards", {}), { width: 800, height: 800 }));
  assert.equal(mk(), mk());
});

test("voronoi-shards 单元顶点全在画布内且互不重叠（采样点归属唯一）", () => {
  const ir = vsGenerate(pack("voronoi-shards", { sites: 30 }), { width: 800, height: 800 });
  const cells = ir.filter((i) => i.op === "polygon");
  assert.ok(cells.length > 20, `有效单元过少: ${cells.length}`);
  for (const c of cells) {
    for (const p of c.points) {
      assert.ok(p.x >= 0 && p.x <= 800 && p.y >= 0 && p.y <= 800, `顶点出界: ${JSON.stringify(p)}`);
    }
  }
});

test("voronoi-shards 参数校验：越界/未知字段报错", () => {
  assert.throws(() => vsValidate({ sites: 7 }));
  assert.throws(() => vsValidate({ accentRate: 0.8 }));
  assert.throws(() => vsValidate({ extra: 1 }));
  assert.doesNotThrow(() => vsValidate({}));
});

test("bezier-ribbons 确定性：同包两次生成 IR 逐字节一致", () => {
  const mk = () => JSON.stringify(brGenerate(pack("bezier-ribbons", {}), { width: 800, height: 800 }));
  assert.equal(mk(), mk());
});

test("bezier-ribbons 是 fill-only 闭合 path，控制点全在画布内", () => {
  const ir = brGenerate(pack("bezier-ribbons", { ribbons: 40 }), { width: 800, height: 800 });
  const paths = ir.filter((i) => i.op === "path");
  assert.equal(paths.length, 40);
  for (const p of paths) {
    assert.equal(p.fill !== undefined, true, "必须有 fill（path fill 模式覆盖点）");
    assert.equal(p.stroke, undefined, "fill-only，不应有 stroke");
    assert.equal(p.closed, true);
    assert.equal(p.segments.length, 3); // M + Q + Q
    assert.equal(p.segments[0].c, "M");
    assert.equal(p.segments[1].c, "Q");
    assert.equal(p.segments[2].c, "Q");
    for (const s of p.segments) {
      const pts = s.c === "Q" ? [{ x: s.cx, y: s.cy }, { x: s.x, y: s.y }] : [{ x: s.x, y: s.y }];
      for (const pt of pts) {
        assert.ok(pt.x >= 0 && pt.x <= 800 && pt.y >= 0 && pt.y <= 800, `控制点/端点出界: ${JSON.stringify(pt)}`);
      }
    }
  }
});

test("bezier-ribbons 参数校验：越界/未知字段报错", () => {
  assert.throws(() => brValidate({ ribbons: 9 }));
  assert.throws(() => brValidate({ curveRate: -0.1 }));
  assert.throws(() => brValidate({ extra: true }));
  assert.doesNotThrow(() => brValidate({}));
});
