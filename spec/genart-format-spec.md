# genart 作品包格式规范 genart/1

> 版本：1.0.0（2026-12-01）
> 状态：稳定（M1b 起，格式字段只增不改；新增字段一律可选）
> 参考实现：本仓库 `src/`（`package.js` / `ir.js` / `renderers/`）

## 0. 一句话定义

**作品包（`.art.json`）是一张"配方卡"**：seed + 算法版本 + 参数 + 渲染目标 + 指纹。
任何兼容运行时拿到同一张卡，必须生成同一张画。

- 作品是**数据**，不是一次渲染的像素；
- 可复现性由**确定性契约**（§4）与**指纹**（§3）保证，由**门禁**（§7）检验；
- 算法与渲染器之间通过 **IR 中间表示**（§6）解耦——算法只写一次，三渲染器各自消费。

## 1. 文件结构

作品包是一个 UTF-8 JSON 对象，扩展名 `.art.json`：

```json
{
  "format": "genart/1",
  "id": "urn:art:radialpetals-42",
  "seed": 42,
  "algorithm": { "id": "radial-petals", "version": "1.0.0" },
  "params": { "symmetry": 8, "layers": 5, "palette": "dorian" },
  "render": { "target": "svg", "width": 800, "height": 800 },
  "fingerprint": "sha256:9f2c..."
}
```

| 字段 | 类型 | 必需 | 说明 |
|---|---|---|---|
| `format` | string | 是 | 恒为 `"genart/1"`。运行时遇到不认识的 format 必须拒绝，不得猜测兼容。 |
| `id` | string | 是 | 人类可读的唯一名。建议 `urn:art:<算法id去连字符>-<seed>`，但运行时不得依赖该约定。 |
| `seed` | integer | 是 | 非负 32 位整数（0–4294967295）。所有随机性的唯一来源。 |
| `algorithm.id` | string | 是 | 算法注册名。运行时必须拒绝未注册的 id，不得静默回退。 |
| `algorithm.version` | string | 是 | 语义化版本。**同 seed 不同版本可以产出不同结果——版本是复现性的必要组成**。 |
| `params` | object | 是 | 算法自定义参数。结构由算法的 `PARAMS_SCHEMA` 定义（§5）。未知字段必须报错。 |
| `render.target` | string | 是 | `"svg"` / `"canvas"` / `"webgl"`。 |
| `render.width` / `render.height` | integer | 是 | `[1, 16384]` 内的整数，逻辑画布尺寸（像素）。 |
| `animation` | object | 否 | 可选动画声明 `{ fps, frames }`（fps 2–60、frames 2–3600，见 `spec/genart-animation-spec.md`）；声明后运行时按 `generateFrame` 逐帧采样，且**纳入指纹**。 |
| `fingerprint` | string | 是 | 按 §3 计算的指纹。运行时必须重算并比对（G2 门禁）。 |

## 2. 规范化 JSON（canonical JSON）

指纹计算与包分享一律使用**规范化形式**：

1. 所有对象键按字典序排序（递归）；
2. 紧凑序列化：无空格、无换行；
3. UTF-8，数字用 JSON 标准十进制表示。

```js
JSON.stringify(sortKeysDeep(obj))
```

理由：JSON 对象键序无语义，规范化杜绝键序差异导致的指纹漂移。

## 3. 指纹（fingerprint）

```
fingerprint = "sha256:" + hex( SHA256( canonicalJSON({ seed, algorithm, params, render[, animation] }) ) )
```

- 参与指纹的字段：`seed`、`algorithm`、`params`、`render`，以及**可选的 `animation`**
  （缺省时不参与，静态包指纹与旧版完全一致；声明后 fps/frames 变化即换指纹）；
- `format`、`id`、`fingerprint` 自身不参与；
- 运行时加载包后必须重算比对，不一致即拒绝（G2）。这是防篡改、防手滑改参数的最高优先级门禁。

## 4. 确定性契约（算法作者必读）

违反任何一条的算法**不合格**，G3 门禁会当场抓住：

1. 所有随机性来自 `seed` 派生的 mulberry32（参考实现 `src/prng.js`）；禁止 `Math.random()`；
2. 禁止依赖 `Date`、`performance.now()`、设备 DPI、字体环境、窗口尺寸；
3. 坐标统一 `round4`（4 位小数）——与 SVG 序列化精度对齐，保证两渲染器消费的数值逐字节一致；
4. 颜色一律 `"#rrggbb"` 十六进制；禁止 `rgba()`、命名色；
5. 同 seed + 同 params + 同算法版本 → IR 逐字节一致。

## 5. 算法与参数（PARAMS_SCHEMA）

每个算法必须声明 `PARAMS_SCHEMA`，运行时据此校验 `params`：

```js
{
  symmetry: { type: "int",   min: 3, max: 16, default: 8 },
  layers:   { type: "int",   min: 1, max: 6,  default: 5 },
  palette:  { type: "enum",  options: ["dorian", "nocturne"], default: "dorian" },
  stepLen:  { type: "float", min: 1.5, max: 6, default: 3 }
}
```

- 支持的类型：`int` / `float` / `enum`；
- 缺失字段取 `default`（显式补齐并写回包，避免隐式默认）；
- **未知字段报错**，不得静默吞掉；
- 越界/类型不符报错。

参考实现里注册一个算法只需导出 `{ ALGORITHM, PARAMS_SCHEMA, validateParams, generate }`
并在 `src/algorithms/index.js` 注册。

## 6. IR 中间表示（算法 ↔ 渲染器契约）

算法**不直接画**。`generate(spec, render)` 返回指令数组，渲染器消费同一份 IR。

### 6.1 指令集

```js
{ op: "circle",  cx, cy, r, fill?, stroke?, stroke_width?, opacity?, linecap?, linejoin? }
{ op: "polygon", points: [{x,y},...],   fill?, stroke?, stroke_width?, opacity? }
{ op: "path",    segments: [...], closed?, fill?, stroke?, stroke_width?, opacity?, linecap?, linejoin? }
```

`path.segments` 支持三种段：

```js
{ c: "M", x, y }                       // 移动
{ c: "L", x, y }                       // 直线
{ c: "Q", cx, cy, x, y }               // 二次贝塞尔
```

### 6.2 上色规则

- `fill` 与 `stroke` **至少其一**；都缺失 → IR 校验失败；
- `stroke` 必须带正数 `stroke_width`；
- `linecap` ∈ `butt`(默认) / `round` / `square`；`linejoin` ∈ `miter`(默认) / `round` / `bevel`；
  仅对 stroke 生效。**流场类高频拐弯的折线必须用 `round`**（见 §8 教训 2）；
- `opacity` 是**元素级语义**：同时作用于 fill 与 stroke，元素内不重复混色（对应 SVG
  `opacity` 属性；Canvas 若同时有 fill 与 stroke，须先离屏合成再整体以 `ctx.globalAlpha`
  叠加，不能对两遍涂色各加一次 alpha），范围 [0,1]；
- `linejoin=miter` 的 `miterlimit` 统一取 **4**（SVG 默认值）；Canvas 默认是 10，渲染器
  必须显式设置，否则尖锐折返会出现比 SVG 更长的尖峰。

### 6.3 渲染器实现要求（防坑清单，均有实测教训背书）

1. **stroke-only 的指令必须输出 `fill="none"`**——SVG 规范的 fill 默认值是黑色，
   严格 SVG 光栅化器（resvg 等）会把开放路径闭合成区域填黑（教训 1）；
2. **fill+stroke 的 `opacity` 必须按组合成**——Canvas 逐遍 `globalAlpha` 会让重叠区
   混合两次（实测差异 9.3%）；需离屏画全不透明元素再整体叠加；
3. **`miterLimit` 显式对齐 4**——Canvas 默认 10，尖锐折返的 miter 尖峰与 SVG 不一致
   （实测差异 3.76%）；
4. 其余见 §8。

## 7. 门禁概览

| 门禁 | 判据 | 口径 |
|---|---|---|
| G1 schema 合法 | JSON Schema + PARAMS_SCHEMA | 拒绝缺字段/越界/未知字段 |
| G2 指纹一致 | 重算 SHA256 = 包内值 | §3 |
| G3 复现一致 | 同包两次渲染逐字节相同 | SVG 字符串与 Canvas 像素各自比对 |
| G4 跨渲染一致 | SVG 光栅 vs Canvas 光栅，**blur(2) 后** stride=4 采样，RGB 距离 >24 判不一致，误差率 <1% | 严格逐点指标同时保留呈报 |

**为什么 G4 要先 blur**（实测数据）：细描边画风（1–2px 线）的合法抗锯齿亚像素差异，
严格逐点比对误差 16%–41%；blur 半径 2 后归零。这与 pixelmatch 排除 AA 像素是同一思路。
不做 blur 的门禁会把"两条都是合法的光栅化结果"判死。

## 8. 已知陷阱（实现者必读，全部来自实测事故）

1. **SVG fill 默认黑色**：stroke-only 指令漏写 `fill="none"` → resvg 填充、Canvas 不填，
   误差 16%–41%。深色背景下**肉眼不可见**，只有像素比对能撕出来。参考实现已修（§6.3.1）。
2. **折线连接样式**：折线拐角样式必须显式声明。高频急转的折线用 `miter` 会在两渲染器
   间产生不同的尖峰截断，推荐 `round`。
3. **AA 差异是常态不是错误**：G4 必须用 AA 不敏感口径（§7）。
4. **确定性来自全程**：IR 生成、序列化、渲染三环都不能引入环境随机性；任何一环漂移，
   G3/G4 会立刻放大成完全不同的图。

## 9. 版本兼容承诺

- `genart/1` 的字段**只增不改**；新增字段一律可选；
- 破坏性演进将升为 `genart/2`，运行时按 `format` 严格分流；
- 算法版本（`algorithm.version`）由算法作者自行演进；同 id 不同版本视为不同算法处理。
