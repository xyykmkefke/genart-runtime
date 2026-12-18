- 状态:已归档（2026-12-18 封存）
- 创建日期:2026-12-12
- 最后更新:2026-12-18
- 一句话说明:生成艺术运行时——可携带作品包(genart/1) + IR + SVG/Canvas/WebGL 三渲染器 + G1–G7 质量门禁 + 画廊/PWA + 骨架算法。
- 归档原因:repro-opt 专项收尾，v1.0.0（封存点 `419df0e`）；移除 gl（audit 7→0）、立项方案入仓已交付；Node WebGL 后端门禁 skipped（浏览器路径不受影响）。text2skeleton / eval-loop 仍以同级相对路径引用本仓，本地克隆须保留同级并列。

## 状态

- **版本**:1.0.0（package.json）
- **当前里程碑**:M0–M4 + A1/A2/A3 + 动画扩展 + PWA + S2 骨架算法 + 画廊骨架集成 + P3a/P3b 表达力扩展，全部完成（详见 README 里程碑）
- **测试命令与数量**:`npm test`（`node --test "test/*.test.mjs"`），**132 项**全绿
- **最近验证**:2026-12-12

## 已知缺口

- P2-3 版本策略：已统一升 1.0.0 并打 `v1.0.0` tag（见 `repro-opt/backlog.md` P2-3）
- P2-4 spec 与代码一致性：已加 `tools/check-spec-code.mjs` 守护（见 `repro-opt/backlog.md` P2-4）
- P0-3 骨架 schema 两份定义漂移：跨仓一致性测试已补（见 `repro-opt/backlog.md` P0-3）

## 仓库边界

- 只负责渲染与身份层（作品包 + 指纹 + 三渲染器 + 门禁 + 画廊/PWA）；语义层在 text2skeleton、评估环在 eval-loop，本仓不做自然语言到骨架的翻译与评分。