import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPackage, verifyPackage, fingerprintOf } from "../src/package.js";
import { renderFrame } from "../src/animation.js";
import { generateFrame, generate, validateParams } from "../src/algorithms/orbit-petals.js";

const RENDER = { width: 400, height: 400 };
const mkPack = () =>
  buildPackage({
    algorithm: "orbit-petals",
    seed: 42,
    params: {},
    render: { target: "svg", width: 400, height: 400 },
    animation: { fps: 30, frames: 120 },
  });

test("orbit-petals 确定性：同 t 两次生成 IR 逐字节一致", () => {
  const pack = mkPack();
  const a = generateFrame(pack, 0.4, RENDER);
  const b = generateFrame(pack, 0.4, RENDER);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test("orbit-petals RNG 与 t 无关：任意相位元素数一致且顶点界内", () => {
  const pack = mkPack();
  const count0 = generateFrame(pack, 0, RENDER).length;
  for (const t of [0.25, 0.5, 0.75, 0.999]) {
    const ir = generateFrame(pack, t, RENDER);
    assert.equal(ir.length, count0, `t=${t} 元素数应与 t=0 一致（RNG 与 t 无关）`);
    for (const inst of ir) {
      if (inst.op === "polygon") {
        for (const p of inst.points) {
          assert.ok(p.x >= 0 && p.x <= 400 && p.y >= 0 && p.y <= 400, `t=${t} 顶点出界: ${JSON.stringify(p)}`);
        }
      }
      if (inst.op === "circle") {
        const outer = inst.r;
        assert.ok(inst.cx - outer >= -0.5 && inst.cx + outer <= 400.5, `t=${t} 圆越界`);
        assert.ok(inst.cy - outer >= -0.5 && inst.cy + outer <= 400.5, `t=${t} 圆越界`);
      }
    }
  }
});

test("orbit-petals 参数上限＋呼吸放大时任意相位不越界（G6 对动画帧必须成立）", () => {
  // 回归：此前 maxR=0.44·min(w,h) 叠加 breatheAmp 放大与层间外推 d 无包络保护，
  // petals=24/layers=5/breatheAmp=0.2 时实测溢出画布 21px（seed 99, t=0）。
  const params = validateParams({ petals: 24, layers: 5, swirl: 3, breatheAmp: 0.2 });
  for (const seed of [0, 7, 99, 2026]) {
    for (let f = 0; f < 24; f++) {
      const t = f / 24;
      const ir = generateFrame({ seed, params }, t, RENDER);
      for (const inst of ir) {
        if (inst.op !== "polygon") continue;
        for (const p of inst.points) {
          assert.ok(
            p.x >= 0 && p.x <= 400 && p.y >= 0 && p.y <= 400,
            `seed=${seed} t=${t.toFixed(3)} 顶点越界: ${JSON.stringify(p)}`
          );
        }
      }
    }
  }
});

test("orbit-petals generate ≡ generateFrame(t=0)", () => {
  const pack = mkPack();
  assert.equal(
    JSON.stringify(generate(pack, RENDER)),
    JSON.stringify(generateFrame(pack, 0, RENDER))
  );
});

test("orbit-petals 参数校验：swirl 整数圈数保证循环", () => {
  assert.throws(() => validateParams({ swirl: 1.5 }));
  assert.doesNotThrow(() => validateParams({}));
});

test("renderFrame 组合矩阵：动画包走 generateFrame、静态包走 generate、负 t 归一", () => {
  const animPack = mkPack();
  const staticPack = buildPackage({ algorithm: "packed-circles", seed: 1, params: {}, render: { target: "svg", width: 400, height: 400 } });
  // 动画包：负 t 归一后与正 t 等价
  assert.equal(
    JSON.stringify(renderFrame(animPack, -0.6)),
    JSON.stringify(renderFrame(animPack, 0.4))
  );
  // 静态包：t 被忽略
  assert.equal(JSON.stringify(renderFrame(staticPack, 0.7)), JSON.stringify(renderFrame(staticPack, 0.1)));
  // 声明 animation 但算法无 generateFrame → renderFrame 抛错（防手改包绕过构建期）
  const tampered = { ...staticPack, animation: { fps: 30, frames: 60 } };
  tampered.fingerprint = fingerprintOf(tampered);
  assert.throws(() => renderFrame(tampered, 0.2));
  // verifyPackage 拒绝非法 animation 字段
  const bad = { ...staticPack, animation: { fps: 99 } };
  bad.fingerprint = fingerprintOf(bad);
  assert.equal(verifyPackage(bad).ok, false);
});

test("renderFrame 相位校验：NaN/Infinity 报 t 本身，而不是 IR 指令", () => {
  // 回归：NaN % 1 仍是 NaN，旧实现会一路生成 NaN 坐标，最后只在 validateIR 报
  // 「指令 #0 cx 必须是有限数字」，完全看不出是调用方传错了相位。
  const pack = mkPack();
  for (const t of [NaN, Infinity, -Infinity]) {
    assert.throws(() => renderFrame(pack, t), /相位 t 必须是有限数/, `t=${t}`);
  }
  // 有限数（含越界与负数）仍正常归一
  assert.doesNotThrow(() => renderFrame(pack, 2.25));
  assert.doesNotThrow(() => renderFrame(pack, -0.6));
});

test("renderFrame 包形状守卫：残缺 params/render/algorithm 报字段错误而非 TypeError", () => {
  // 回归：旧实现直接 generate，缺 params 会抛「Cannot destructure property symmetry」，
  // params 为字符串则报「未知调色板 undefined」，看不出是包字段坏了。
  const base = {
    seed: 42,
    algorithm: { id: "radial-petals" },
    params: { symmetry: 8, layers: 5, palette: "dorian" },
    render: { target: "svg", width: 100, height: 100 },
  };
  assert.throws(() => renderFrame(null, 0), /pack 必须是对象/);
  assert.throws(() => renderFrame({ ...base, algorithm: undefined }, 0), /algorithm\.id/);
  assert.throws(() => renderFrame({ ...base, params: undefined }, 0), /params 必须是对象/);
  assert.throws(() => renderFrame({ ...base, params: [] }, 0), /params 必须是对象/);
  assert.throws(() => renderFrame({ ...base, render: undefined }, 0), /render 必须是/);
  assert.throws(() => renderFrame({ ...base, render: { width: 0, height: 100 } }, 0), /render 必须是/);
  assert.throws(() => renderFrame({ ...base, render: { width: "100", height: 100 } }, 0), /render 必须是/);
  assert.doesNotThrow(() => renderFrame(base, 0));
});

test("animation 纳入指纹：fps 变化改指纹；静态包指纹向后兼容", () => {
  const base = {
    seed: 42,
    algorithm: { id: "orbit-petals", version: "1.0.0" },
    params: { petals: 10, layers: 3, swirl: 1, breatheAmp: 0.06, palette: "dorian" },
    render: { target: "svg", width: 400, height: 400 },
  };
  const fpNoAnim = fingerprintOf(base);
  const fp30 = fingerprintOf({ ...base, animation: { fps: 30, frames: 120 } });
  const fp60 = fingerprintOf({ ...base, animation: { fps: 60, frames: 120 } });
  assert.notEqual(fp30, fp60, "fps 不同指纹必须不同");
  assert.notEqual(fp30, fpNoAnim, "声明 animation 指纹必须变化");
  // 构建产物指纹 = 手算指纹
  const pack = mkPack();
  assert.equal(pack.fingerprint, fp30);
});

test("buildPackage animation 校验：越界 fps/frames 报错", () => {
  assert.throws(() =>
    buildPackage({ algorithm: "orbit-petals", seed: 1, params: {}, render: { target: "svg", width: 100, height: 100 }, animation: { fps: 1, frames: 60 } })
  );
  assert.throws(() =>
    buildPackage({ algorithm: "orbit-petals", seed: 1, params: {}, render: { target: "svg", width: 100, height: 100 }, animation: { fps: 30, frames: 1 } })
  );
  assert.throws(() =>
    buildPackage({ algorithm: "orbit-petals", seed: 1, params: {}, render: { target: "svg", width: 100, height: 100 }, animation: { fps: 30, frames: 60, extra: 1 } })
  );
});
