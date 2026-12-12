# genart-runtime 依赖安全审计（2026-12-12）

> 原始报告：`repro-opt/evidence/genart-audit.md`。本文件为仓库内留存结论。
> 审计环境：Node 24 / npm（工作区 `.repos/genart-runtime`，HEAD `83853d0`）。

## 结论

- `npm audit`：**7 个受影响包**（1 critical / 2 high / 4 moderate），**全部为 devDependencies**。
- `npm audit --omit=dev`：**0 漏洞**（生产依赖零暴露）。
- GitHub 提示的「20 条（16 high / 4 moderate）」是 advisory 条目口径；npm 按受影响包聚合（`tar` 一个包即覆盖多条 GHSA）。

## 分级

| 级别 | 说明 | 数量 |
|---|---|---|
| A · 可直接修 | `npm audit fix` 显示 `up to date`，无非破坏路径 | 0 |
| B · 需 `--force` / 主版本 | `tar`(C)、`cacache`(H)、`node-gyp`(H)、`gl`(M)、`glob`(M)、`make-fetch-happen`(M)、`minimatch`(M) | 7 |
| C · 无修复版本 | — | 0 |

**唯一自动路径**是 `npm audit fix --force` → 把 `gl` 8.1.6 **降到** 6.0.2（实为降级），破坏 Node WebGL 后端，属高破坏低收益。

## 决策（不盲修）

1. **不执行** `npm audit fix --force`。
2. 生产/CI 用 `npm ci --omit=dev` 隔离：生产零暴露。
3. 后续评估**移除 `gl`**（仅在 `src/renderers/webgl.js` 动态 import、`tools/verify.mjs` 的 WebGL 后端探测、`test/webgl.test.mjs` 使用；Windows dev 机本就 `ERR_DLOPEN_FAILED` 跳过），改用 `@napi-rs/canvas` / 浏览器 WebGL，根除整条链。
4. 若必须保留 `gl`，用 `overrides` 定向升 `node-gyp>=11.6` / `tar>=8.0.2` / `glob>=13.0.7` / `minimatch>=11.0.1`，再 `npm ci && npm test` 验证，**不降级 gl**。

## 复现与回滚

```bash
npm audit --json
npm audit --omit=dev --json
npm audit fix --dry-run
# 回滚：
git checkout -- package.json package-lock.json && npm ci
```