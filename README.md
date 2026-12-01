# genart-runtime · 生成艺术运行时内核

> M1b 已完成（2026-12-01）：格式规范 v1.0.0 + JSON Schema + 外部校验工具发布。

## 这是什么

一个可携带的"作品包"格式（`.art.json`）+ 本地运行时：同一个包在任何渲染器上生成同一张画，并带质量门禁自动筛掉差作品。作品是数据（配方卡），不是一次渲染的像素。

完整立项依据见 `../参考/立项方案.md`。

## 门禁实测数据（8 包，stride=4，maxDelta=24，各 40000 采样点）

| 算法 | G2 指纹 | G3 复现 | G4 严格 | G4 blur=2（门禁判据） |
|---|---|---|---|---|
| radial-petals ×4 | 4/4 过 | 逐字节一致 | 0.045%–0.130% | **0.000%** |
| flow-field ×2 | 2/2 过 | 逐字节一致 | 0.6%（修复后） | **0.000%** |
| packed-circles ×2 | 2/2 过 | 逐字节一致 | 1.6%–1.9% | **0.000%** |

G4 门禁判据采用 AA 不敏感指标（比对前双方 blur 半径 2）：严格逐点比对会把合法的抗锯齿
亚像素差异误判为不一致（细线画风尤甚），blur 后只留结构性差异——这与 pixelmatch
排除 AA 像素是同一思路。报告同时保留严格指标，两个数字都如实呈现。

## IR 表达力验证的两个实测教训（M1 核心产出）

1. **SVG fill 默认值陷阱**：stroke-only 指令若不显式 `fill="none"`，resvg 会把开放
   路径闭合成区域做黑色填充（SVG 规范行为），Canvas 侧无此默认——两边结果必然分叉。
   该 bug 在深色背景下肉眼完全不可见（黑色填充融进背景），是逐像素比对把它撕出来的。
2. **AA 不敏感比对是必须品**：细线画风（1-2px 描边）的严格逐点误差 16%–41%，
   blur=2 后归零；packed-circles 同理 1.6%→0%。画风格越密、线越细，越需要此指标。

另：折线需要显式 `linejoin/linecap`（已入 IR 校验枚举，round 推荐用于流场类画风）。

## 结构

```
spec/
  genart-format-spec.md   genart/1 格式规范 v1.0.0（对外可分享）
  genart-1.schema.json    JSON Schema draft-07
src/
  prng.js                mulberry32 确定性 PRNG（禁 Math.random/Date）
  ir.js                  IR 中间表示 + 校验（circle/polygon/path，fill/stroke 双模式）
  palette.js             命名调色板与颜色工具
  package.js             作品包构建 / 规范化 JSON / SHA256 指纹（G1/G2）
  gates.js               门禁比较原语（exactCompare / sampleCompare / boxBlurRGBA）
  algorithms/
    index.js             算法注册表（id → 模块）
    radial-petals.js     放射花瓣（填充类）
    flow-field.js        流场线条（描边类，压力测试指令量与描边表达力）
    packed-circles.js    贪心圆填充（压力测试循环确定性）
  renderers/
    svg.js               IR → SVG 字符串（无 DOM 依赖）
    canvas.js            IR → Canvas2D 调用（Node/浏览器共用）
tools/
  verify.mjs             验收总控：渲染 → 光栅化 → 门禁 → 报告
  diagnose-flowfield.mjs / bisect-polyline.mjs / isolate-flowfield.mjs /
  ink-loss.mjs / zoom-diff.mjs / visual-diff.mjs / test-supersample.mjs
                         差异根因诊断链（fill=none 陷阱就是这条链挖出来的）
test/                    node --test，34 项
examples/                hero-* 三件套 + m0-report.json
```

## 用法

```bash
npm install
npm test          # 34 项测试
npm run verify    # 三算法验收：输出 m0-report.json + hero-* 产物

# 校验任意 .art.json（外部可用，JSON 报告 + 摘要）
node tools/validate-package.mjs path/to/xxx.art.json
```

## 确定性契约（算法作者必读）

1. 所有随机性来自 `seed` 派生的 mulberry32（`src/prng.js`），禁止 `Math.random()`；
2. 禁止依赖 `Date` / `performance.now()` / 设备 DPI / 字体环境；
3. 颜色一律 `#rrggbb`；坐标建议 `round4`（与 SVG 序列化对齐）；
4. 同 seed + 同 params + 同算法版本 → IR 逐字节一致，G3 门禁会验证；
5. stroke-only 指令交由渲染器自动补 `fill="none"`；折线推荐 `linejoin/linecap: "round"`。

## 路线图

- [x] M0 可行性验证（radial-petals 双渲染器，误差 0.042%–0.137% < 1%）
- [x] M1a IR 表达力验证（三算法全绿 + fill=none 陷阱修复）
- [x] M1b 格式正式化（spec v1.0.0 + JSON Schema + validate-package.mjs）
- [ ] M2 WebGL 后端 + G5–G7 门禁 + 报告输出
- [ ] M3 画廊 + PNG/SVG 导出
- [ ] M4 算法扩展 + 公开文档
