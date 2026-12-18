# genart-runtime · 可复现生成艺术运行时

> **已封存（2026-12-18）**：本仓库不再维护、不接受功能改动；内容保留供查阅与复用。封存原因与复用提示见 [STATUS.md](STATUS.md)；解封须先在工作区 `TODO.md` 封存登记表登记原因。

> 一个可携带的"作品包"格式（`.art.json`）+ 本地运行时：同一个包在任何渲染器上生成**同一张画**，并带质量门禁自动筛掉坏作品。
>
> 作品是数据（配方卡），不是一次渲染的像素。把 `.art.json` 发给别人，任何运行时都能复现同一张画。

当前状态：**M0–M4 + A1/A2/A3 + 动画扩展 + PWA + S2 骨架算法 + 画廊骨架集成 + P3a/P3b 表达力扩展全部完成**。十个算法（含骨架扁平插画与多主体 skeleton-combo）、五调色板、SVG/Canvas 双渲染器（Node 可验证）+ 浏览器原生 WebGL、七道门禁、单文件画廊（47 作品含 4 幅动画、11 幅骨架插画与 4 幅多主体组合）、动画时序规范、骨架 schema，测试 132 项全绿，门禁 34 包全过。

完整立项依据见 `docs/立项方案.md`（仓内，随仓库分发）。

## 快速开始

```bash
npm install
npm test               # 132 项测试
npm run verify         # 三渲染器验收：G1-G7 门禁 + 坏作品筛查 → examples/m0-report.json
npm run build:gallery  # 产出 dist/gallery.html（单文件，无外部请求）
npm run build:pwa      # 产出 dist/pwa/（多文件 PWA：可安装、离线缓存、实验室面板）
npm run preview:gallery  # 核验画廊交付物：抽包验指纹 + 渲染缩略拼图

# 校验任意 .art.json（外部可用，JSON 报告 + 摘要）
node tools/validate-package.mjs path/to/xxx.art.json
```

## 画廊

双击打开 `dist/gallery.html` 即用：**47 幅内嵌作品包**（含 4 幅动画、11 幅骨架扁平插画与 4 幅多主体组合）在打开时由确定性算法即时渲染。点开详情可**重摇种子**（浏览器端重签指纹再渲染）、**播放/暂停动画**、**导出 SVG / PNG / .art.json**。

单文件原则：JS 内联、作品包内联、无外部请求——双击打开或任意静态托管都能用。

### PWA 版（dist/pwa/）

`npm run build:pwa` 产出多文件 PWA 版（单文件画廊保持不变，两者作品清单一致）：

- **可安装**：manifest + 应用图标（192/512，由 radial-petals 作品生成）；
- **离线可用**：Service Worker 预缓存全部壳资源（cache-first），断网打开即完整画廊；
- **实验室面板**：现场选算法（八种）/ 调色板（五种）/ 种子，即时渲染预览，导出 .art.json / PNG / SVG——渲染确定性意味着同样的输入永远得到同一指纹。

注意：SW 仅在 http(s) 或 localhost 下注册（file:// 打开时页面仍可正常使用，只是不安装/不离线缓存）。

## 十个算法

| 算法 | 画风 | 对 IR 的压力测试点 |
|---|---|---|
| `radial-petals` | 放射花瓣 | fill 模式、polygon 规模化、旋转几何 |
| `flow-field` | 流场线条 | stroke 模式、数万段折线、linecap/linejoin |
| `packed-circles` | 贪心圆填充 | circle 规模化、循环确定性（每步依赖全部历史） |
| `mosaic-tiles` | 抖动网格拼贴 | polygon 大批量（~350 片）、跳格分支的 RNG 消耗纪律 |
| `wave-lines` | 正弦波纹线族 | path 的 Q 二次曲线密度、linecap 三枚举混用、行间 opacity 渐变 |
| `voronoi-shards` | 泰森多边形碎片 | 半平面裁剪纯算术确定性、耳切对任意凸多边形的适应性 |
| `bezier-ribbons` | 闭合月牙彩带 | **path fill 模式首个真实覆盖**、凹多边形耳切、贝塞尔凸包性质 |
| `orbit-petals` | 轨道花瓣（动画） | **时序扩展首个实现**：骨架固定姿态随时间（RNG 与 t 无关）、整圈旋转 + 分层呼吸保证 f(0)≡f(1) |
| `skeleton-flat` | 骨架扁平插画（可验证文生图） | **语义层首个实现**：骨架 JSON 进 params 参与指纹，seed 只控风格（配色+细节抖动），同骨架异 seed 换外衣 |
| `skeleton-combo` | 骨架多主体插画（P3b） | 骨架数组按 row/column 布局，每主体独立子随机流选色；主体顺序/layout/gap 进指纹 |

每个算法自带 `PARAMS_SCHEMA` + `validateParams`（未知字段报错、缺失补默认、越界抛错），注册于 `src/algorithms/index.js`。

## 渲染器（Node 可验证 SVG/Canvas 双渲染器 + 浏览器原生 WebGL）

同一份 IR（与渲染器无关的几何指令集：circle / polygon / path，fill/stroke 双模式）由后端各自消费：

- **SVG**（resvg-js）：字符串拼装，无 DOM 依赖（Node 可验证）；
- **Canvas2D**（@napi-rs/canvas）：Node/浏览器共用同一份代码（Node 可验证）；
- **WebGL**（浏览器原生）：几何三角化 + 描边转填充，2× 超采样模拟 MSAA。浏览器原生 WebGL 渲染能力完整保留；Node 端 headless-gl 已移除，Node 环境**跳过**该后端（不参与 Node 门禁）。

## 七道门禁（G1-G7）

| 门禁 | 口径 | 34 包实测 |
|---|---|---|
| G1/G2 格式+指纹 | canonical JSON（键字典序）+ SHA256 重算一致 | 34/34 过 |
| G3 复现 | 同渲染器双次渲染逐字节相同 | 34/34 全等 |
| G4 跨渲染 | SVG vs Canvas，blur=2 采样，阈值 1% | 34/34 = **0.000%** |
| G4-WebGL | ±WebGL，blur=4 + 2× 超采样，阈值 2%（近似渲染）；**Node 端无 gl → skipped（browser-only）** | Node 环境 skipped（不计入失败；浏览器 WebGL 渲染能力保留） |
| G5 对比度 | 双层：地板 1.2 抓隐身画 + ≥60% 元素达 WCAG 3.0 | 34/34 过（含浅背景调色板 aubade，地板 1.26–4.98） |
| G6 不越界 | 顶点 + Q 曲线弧身按墨迹外延收缩（square 帽按 √2 半宽）+ AA 容差 0.5 | 34/34 过 |
| G7 版本兼容 | 包 vs 运行时算法主版本一致 | 34/34 过 |

**门禁有效性已验证**：故意构造的四类坏作品（隐身画→G5、越界圆→G6、超前版本→G7、静态算法声明 animation→G1）全部被筛掉（见 `examples/m0-report.json` 的 badWorks）。

## 格式规范

`spec/genart-format-spec.md`（genart/1 v1.0.0）+ `spec/genart-1.schema.json`（JSON Schema draft-07，`additionalProperties: false`）。要点：

- canonical JSON：键字典序排列，指纹 = SHA256(canonical JSON)；
- 颜色一律 `#rrggbb`，禁止 rgba/命名色（保证渲染器解析一致）；
- opacity 为元素级语义（同时作用于 fill 与 stroke，元素内不重复混色）；
- fill 与 stroke 至少其一；stroke 必须带正 `stroke_width`；linecap（butt/round/square）与 linejoin（miter/round/bevel）可选；path 支持 M/L/Q 段与 closed 闭合；
- 同主版本内字段只增不改（G7 兼容承诺）。

## 调色板

`src/palette.js` 注册表内置五个调色板：`dorian`（多利安）、`nocturne`（夜曲）、`aubade`（晨曲，唯一浅背景）、`rhapsody`（狂想曲，高饱和撞色）、`reverie`（幻想曲，低饱和雾感）。

每个调色板 = 背景 + 6 前景色 + 3 点缀色，颜色一律 `#rrggbb`。算法参数里的 `palette` 枚举**从注册表键派生**（`Object.keys(PALETTES)`）——新增调色板零算法改动，新名即刻全算法可用。

## 动画（时序扩展）

`spec/genart-animation-spec.md`：作品包新增**可选** `animation: { fps, frames }` 声明，算法可选实现 `generateFrame(spec, t, render)`（t 为循环相位）。

三条硬契约：**作品包仍是单文件配方卡**（不存帧，时间参数化）、**RNG 与 t 无关**（骨架固定姿态随时间）、**必须循环**（f(0) ≡ f(1)）。渲染器零改动；门禁按采样帧（t = 0, 1/3, 2/3）验证 G2–G7；画廊详情页自动播放。无 `animation` 字段 = 静态作品，行为与旧版完全一致（指纹向后兼容）。

## 骨架（可验证文生图语义层）

`spec/skeleton-schema-v1.md` + `src/skeleton.js`：骨架 JSON = 单主体扁平插画的语义数据（有序部件列表 + 风格槽位 role），由 `skeleton-flat` 算法渲染——**骨架进 params 参与指纹**，seed 只控风格化（对比度约束选色 + 细节抖动）。

示范骨架：`examples/skeletons/` 共 10 个主体——cat.json（S1 示范猫转写）、bot.json（第二主体证一般性），以及语义层管线产出的 7 个入库骨架（雪人/火箭/蘑菇/企鹅/兔子/圣诞树/茶杯）与 rect 多 shape 混用示范 house（P3a）。同骨架异 seed/异调色板 = 同形异色的身份唯一作品。骨架作品已收进画廊与 PWA（`tools/curated-works.mjs`）；多主体组合由 `skeleton-combo`（第 10 个算法，P3b）承载——骨架数组左右并排、每主体独立子随机流选色，主体顺序与数组都进指纹。

跨环境指纹用纯 JS 同步 SHA-256（`src/hash.js`，经 NIST 向量与 node:crypto 对照验证）——浏览器与 Node 走同一份指纹代码。

## 确定性契约（算法作者必读）

1. 所有随机性来自 `seed` 派生的 mulberry32（`src/prng.js`），禁止 `Math.random()`；
2. 禁止依赖 `Date` / `performance.now()` / 设备 DPI / 字体环境；
3. **分支即状态**：每个 RNG 消耗路径（含提前 continue/break）必须逐运行一致；
4. 颜色一律 `#rrggbb`；坐标用 `round4`（与 SVG 序列化对齐）；
5. 同 seed + 同 params + 同算法版本 → IR 逐字节一致（G3 验证）；
6. 描边顶点要预留墨迹外延（G6 口径：普通顶点按半宽、square 帽端点按 √2 半宽、Q 曲线弧身按采样点校验）。

## 实测教训（八条，全部来自门禁真实抓捕）

1. **SVG fill 默认黑色陷阱**（M1）：stroke-only 指令漏 `fill="none"` 会按规范闭合成黑色填充，深色背景下肉眼不可见——渲染器自动补齐，教训写进 spec §8。
2. **AA 差异误判**（M1）：细线逐点误差 16%–41% 全是抗锯齿，blur 后采样归零；WebGL 用更大 blur 半径。
3. **NDC 与帧缓冲解耦**（M2）：超采样时误用帧缓冲尺寸归一化 IR 坐标 → 画面缩进四分之一画布。
4. **绝对 3.0 对比度阈值错杀好作品**（M2）：改双层门禁（地板 + 覆盖率），阈值有实测分布背书。
5. **G6 描边半宽是收缩不是放宽**（M2）：墨迹从顶点向外延伸，实现反了会漏掉贴边粗线；Q 曲线弧身与 square 帽角点是同类外延，只查段端点也会漏（已补采样与 √2 边距）。
6. **元素内自重叠重复混色**（M4）：描边三角化的关节扇与四边形重叠，直接 SRC_ALPHA 混合会把粗描边中心线的 alpha 平方（实测 SVG vs WebGL 失配 5.08%）；改模板两遍法（掩码 + 单次合成）后归零。
7. **linecap 语义必须显式实现**（M4）：WebGL 旧版一律画圆帽，butt/square 帽在端点漂移；现已按枚举实现（square 帽 = 切向延伸半宽）。
8. **坐标变换只能套一层**（M4）：给按 IR 坐标设计的绘制函数传 NDC 坐标会被二次变换扔出画布——全屏四边形必须用 IR 坐标定义。

## 结构

```
spec/
  genart-format-spec.md   genart/1 格式规范 v1.0.0（对外可分享）
  genart-animation-spec.md 时序扩展规范 v1.0.0（动画声明 + generateFrame 契约）
  skeleton-schema-v1.md   骨架 schema v1.0.0（可验证文生图语义层）
  genart-1.schema.json    JSON Schema draft-07（含可选 animation 字段）
src/
  prng.js                mulberry32 确定性 PRNG（禁 Math.random/Date）
  ir.js                  IR 中间表示 + 校验（circle/polygon/path，fill/stroke 双模式）
  skeleton.js            骨架 schema 校验（skeleton/1：有序部件 + 风格槽位 role）
  animation.js           动画运行时：包 + 相位 t → 帧 IR（组合矩阵校验）
  palette.js             命名调色板与颜色工具
  package.js             作品包构建 / 规范化 JSON / SHA256 指纹（G1/G2）
  hash.js                纯 JS 同步 SHA-256（跨环境指纹，node:crypto 对照验证）
  gates.js               门禁：比较原语 + G5 对比度 / G6 越界 / G7 版本兼容
  algorithms/
    index.js             算法注册表（id → 模块）
    radial-petals.js     放射花瓣
    flow-field.js        流场线条
    packed-circles.js    贪心圆填充
    mosaic-tiles.js      抖动网格拼贴
    wave-lines.js        正弦波纹线族
    voronoi-shards.js    泰森多边形碎片（半平面裁剪）
    bezier-ribbons.js    闭合贝塞尔月牙彩带（path fill 首覆盖）
    orbit-petals.js      轨道花瓣（动画示范，时序扩展首实现）
    skeleton-flat.js     骨架扁平插画（可验证文生图语义层，seed 只控风格）
  renderers/
    svg.js               IR → SVG 字符串（无 DOM 依赖）
    canvas.js            IR → Canvas2D 调用（Node/浏览器共用）
    webgl.js             IR → WebGL（三角化 + 描边模板两遍合成 + linecap）
  browser-entry.js       浏览器运行时入口（重摇种子 / 渲染 / 导出 / 画廊装配）
tools/
  verify.mjs             验收总控：三渲染器 + G1-G7 + 坏作品筛查 + 报告
  build-gallery.mjs      esbuild 打包 → 注入单文件 dist/gallery.html（47 作品）
  build-pwa.mjs          esbuild 打包 → 多文件 PWA（dist/pwa/，含实验室面板与 SW）
  curated-works.mjs      画廊/PWA 共用的 42 件展品清单（单一事实来源）
  gallery-preview.mjs    画廊交付物核验：抽包验指纹 + 缩略拼图
  validate-package.mjs   三层校验 CLI（schema / 结构 / 指纹+算法参数）
  diagnose-*.mjs         差异根因诊断链（M1/M4）
test/                    node --test，132 项
dist/
  gallery.html           画廊单文件产物（47 作品含 4 动画 + 11 骨架插画 + 4 多主体，构建生成，已入库可直接打开）
  pwa/                   PWA 多文件产物（index.html + runtime.js + sw.js + manifest + 图标，构建生成，已入库）
examples/                hero-* 三渲染器产物 + m0-report.json + gallery-preview.png
```

## 路线图

- [x] M0 可行性验证（radial-petals 双渲染器，误差 0.042%–0.137% < 1%）
- [x] M1a IR 表达力验证（三算法全绿 + fill=none 陷阱修复）
- [x] M1b 格式正式化（spec v1.0.0 + JSON Schema + validate-package.mjs）
- [x] M2 三渲染器 + 全部门禁（WebGL 后端 + G5/G6/G7 + 坏作品筛查验证）
- [x] M3 画廊 + 导出（单文件 gallery.html + 重摇种子 + SVG/PNG/.art.json 导出）
- [x] M4 算法扩展 + 公开文档（五算法 + 描边元素级 alpha 模板修复 + linecap 补齐）
- [x] A1 算法扩展二期（七算法：voronoi-shards 半平面裁剪 + bezier-ribbons 填补 path fill 空缺）
- [x] A2 调色板系统化（五调色板 + palette 枚举从注册表派生，新增零算法改动）
- [x] A3 仓库公开发布
- [x] 动画支持（时序 IR 扩展：animation 声明 + generateFrame 契约 + 采样帧门禁 + 画廊播放）
- [x] PWA 版（多文件分发：可安装 + SW 离线缓存 + 实验室参数面板；单文件画廊保持不变）
- [x] S2 骨架算法（skeleton/1 schema + skeleton-flat：同骨架异 seed 换外衣，门禁 22 包全过）
