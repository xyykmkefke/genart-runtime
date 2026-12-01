# genart-runtime · 生成艺术运行时内核

> M2 已完成（2026-12-01）：**三渲染器（SVG/Canvas/WebGL）+ G1-G7 全部门禁**。

## 这是什么

一个可携带的"作品包"格式（`.art.json`）+ 本地运行时：同一个包在任何渲染器上生成同一张画，并带质量门禁自动筛掉差作品。作品是数据（配方卡），不是一次渲染的像素。

完整立项依据见 `../参考/立项方案.md`。

## 门禁实测数据（8 包，三渲染器，各 40000 采样点）

| 门禁 | 口径 | 实测 |
|---|---|---|
| G2 指纹 / G3 复现 | SHA256 重算 / 双次渲染逐字节一致 | 8/8 全过 |
| G4 SVG vs Canvas | blur=2 后采样，阈值 1% | 8/8 = **0.000%** |
| G4w ±WebGL | blur=4 + 2× 超采样，阈值 2%（近似渲染） | 0.00%–1.49%，8/8 过 |
| G5 配色对比度 | 地板 1.2 + ≥60% 元素达 WCAG 3.0 | 8/8 过（实测地板 1.50–4.24，覆盖 80%–100%） |
| G6 不越界 | 顶点区间按描边半宽收缩 + AA 容差 0.5 | 8/8 过 |
| G7 版本兼容 | 包 vs 运行时主版本一致 | 8/8 过 |

**门禁有效性已验证**：故意构造的三类坏作品（隐身画/越界圆/超前版本）全部被对应门禁筛掉（见报告 badWorks）。

## 实测教训（M2 新增两条，总计六条）

1. **绝对 3.0 对比度阈值会错杀好作品**：低对比"轻语"笔触是合法美学（好作品实测 min 1.50–3.06），改成双层门禁（地板抓隐身画 + 覆盖率保可读性），阈值有实测分布背书。
2. **G6 的描边半宽是收缩不是放宽**：墨迹从顶点向外延伸半宽，顶点允许区间应收窄；实现反了会漏掉贴边粗线。同期 flow-field 也补了半宽边距（门禁反向驱动算法修正）。
3. **NDC 归一化与帧缓冲分辨率解耦**：WebGL 超采样时若用帧缓冲尺寸归一化 IR 坐标，画面会缩进四分之一画布（实测 90% 不匹配）。

M1 教训（fill 默认黑色陷阱、AA 不敏感比对）见 spec §8。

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
  gates.js               门禁：比较原语 + G5 对比度 / G6 越界 / G7 版本兼容
  algorithms/
    index.js             算法注册表（id → 模块）
    radial-petals.js     放射花瓣（填充类）
    flow-field.js        流场线条（描边类）
    packed-circles.js    贪心圆填充
  renderers/
    svg.js               IR → SVG 字符串（无 DOM 依赖）
    canvas.js            IR → Canvas2D 调用（Node/浏览器共用）
    webgl.js             IR → WebGL（耳切三角化 + 描边转填充 + 2× 超采样降采样）
tools/
  verify.mjs             验收总控：三渲染器 + G1-G7 + 坏作品筛查 + 报告
  diagnose-*.mjs 等      差异根因诊断链（M1 建）
test/                    node --test，48 项
examples/                hero-* 三渲染器产物 + m0-report.json
```

## 用法

```bash
npm install
npm test          # 48 项测试
npm run verify    # 三渲染器验收：输出 m0-report.json + hero-* 产物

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
- [x] M2 三渲染器 + 全部门禁（WebGL 后端 + G5/G6/G7 + 坏作品筛查验证）
- [ ] M3 画廊 + PNG/SVG 导出
- [ ] M4 算法扩展 + 公开文档
