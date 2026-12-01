# genart-runtime · 生成艺术运行时内核

> M0 原型（2026-12-01）：**作品包 + 本地运行时 + 质量门禁** 的可行性已验证。

## 这是什么

一个可携带的"作品包"格式（`.art.json`）+ 本地运行时：同一个包在任何渲染器上生成同一张画，并带质量门禁自动筛掉差作品。作品是数据（配方卡），不是一次渲染的像素。

完整立项依据见 `../参考/立项方案.md`。

## M0 已验证的结论（实测数据）

| 门禁 | 口径 | 实测结果 |
|---|---|---|
| G2 指纹一致 | 重算 SHA256 = 包内 fingerprint | 4/4 包通过 |
| G3 复现一致 | 同包双次渲染 | SVG 与 Canvas 均逐字节一致 |
| G4 跨渲染一致 | SVG(resvg) vs Canvas，stride=4 采样、RGB 距离>24 判不一致 | 误差率 0.042%–0.137%，全部 < 1% 阈值 |

**立项方案的核心假设成立**：IR 中间表示可以把"跨渲染器可复现"收敛到渲染映射层，误差远低于阈值。

## 结构

```
src/
  prng.js                mulberry32 确定性 PRNG（禁 Math.random/Date）
  ir.js                  IR 中间表示 + 校验（circle/polygon/path，#rrggbb）
  palette.js             命名调色板与颜色工具
  package.js             作品包构建 / 规范化 JSON / SHA256 指纹（G1/G2）
  gates.js               门禁比较原语（exactCompare / sampleCompare）
  algorithms/
    radial-petals.js     示例算法（含 PARAMS_SCHEMA 与确定性契约）
  renderers/
    svg.js               IR → SVG 字符串（纯字符串拼装，无 DOM 依赖）
    canvas.js            IR → Canvas2D 调用（Node/浏览器共用）
tools/
  verify.mjs             M0 验收总控：渲染 → 光栅化 → 门禁 → 报告
test/                    node --test，19 项
examples/                verify.mjs 产物（hero.svg / 双 PNG / m0-report.json）
```

## 用法

```bash
npm install
npm test          # 19 项测试
npm run verify    # M0 验收：输出 m0-report.json + 示例图
```

## 确定性契约（算法作者必读）

1. 所有随机性来自 `seed` 派生的 mulberry32（`src/prng.js`），禁止 `Math.random()`；
2. 禁止依赖 `Date` / `performance.now()` / 设备 DPI / 字体环境；
3. 颜色一律 `#rrggbb`；坐标建议 `round4`（与 SVG 序列化对齐）；
4. 同 seed + 同 params + 同算法版本 → IR 逐字节一致，G3 门禁会验证。

## 路线图

- [x] M0 可行性验证（本次）
- [ ] M1 最小内核：作品包 schema 正式 spec + 更多算法 + G1–G3 完整落地
- [ ] M2 WebGL 后端 + G5–G7 门禁 + 报告输出
- [ ] M3 画廊 + PNG/SVG 导出
- [ ] M4 算法扩展 + 公开文档
