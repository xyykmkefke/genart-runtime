# 让 AI 画的每一张图都可验证：一条"LLM 只填表、算法管渲染"的文生图链路

> 三个开源仓库构成的完整管线：文本进来，出去的是一张带 SHA-256 指纹、可逐字节复现、每次修改可归因的扁平插画。本文所有数字均来自仓库真实产物，来源逐一标注。

## 一、痛点：VLM 文生图最大的问题不是"画得差"，而是"没法验"

当前主流的视觉语言模型（VLM）文生图走的是一条黑盒路径：文本进，像素出。它当然能画出惊艳的图，但存在两个至今没有好答案的问题：

**幻觉无法定位。** 模型把猫画成了三条腿，你知道不对，但你说不清"错在哪个参数"。要修，只能重新生成一整张图——而重新生成是随机的，可能把原本正确的部分也改坏。你无法对画中某个局部说"只把这个圆往下移 20 像素"，因为画里根本没有"圆"这个概念，只有一坨像素。

**结果不可复现。** 同样的 prompt 喝两次，得到两张不同的图。没有指纹、没有身份，你无法证明"这张图就是由这段描述确定的"，更无法把它作为可引用、可审计的资产。

问题的根源在于：**"画图"这件事被整个塞进了模型内部**。理解语义、决定构图、选择颜色、生成像素——全在一次前向传播里完成，中间没有任何可检查、可编辑的表示。

## 二、思路：把"画图"拆成填表和执行

这条链路（三个仓库：genart-runtime / text2skeleton / eval-loop，均在 GitHub xyykmkefke 名下公开）的做法是反过来——**把像素生成从模型手里拿走，只留一张参数表给 LLM**：

```
自然语言 ──LLM──▶ 骨架 JSON（几何参数表）──确定性算法──▶ SVG/PNG + SHA-256 指纹
                        ▲                    │
                        └── VLM 评分 → 结构化 patch 回调 ──┘
```

- **LLM 只做语义翻译**：把"画一只坐着的橘猫"翻译成一张几何参数表——哪个部件是椭圆、圆心在哪、半径多大、线条多宽。注意这张表里**没有颜色字段**，LLM 不做任何审美决策。
- **算法管渲染**：参数表交给确定性生成艺术算法，输出逐字节可复现的图。同输入跨环境必得同图。
- **评分回调闭环**：VLM 看图打分，反馈必须是结构化的 patch（"part=head, field=cy, delta=+20"），回调到参数表后毫秒级重渲染。

骨架 JSON 是天然的"可编辑表示"：VLM 的每条建议有明确落点（部件 ID + 字段），每次修改可归因，每张图有唯一指纹。这就是"可验证"三个字的含义。

**指纹有什么用？** 因为骨架进 params 参与指纹计算，换一只猫 = 换一个指纹 = 新的身份唯一作品。同一张图在任何机器上重算指纹都一致，于是它可以被引用、被审计、被作为数字资产确权；补丁前后的两张图指纹不同，修改历史因此天然可追溯。对比之下，扩散模型的输出连"同一张图"的定义都给不出来。

## 三、三层架构：每一层各管一件事

### 第 1 层 · genart-runtime：渲染与身份层

一个可携带的"作品包"格式 `.art.json`——作品是数据（配方卡），不是一次渲染的像素。工程亮点：

- **10 算法 / 5 调色板 / 3 渲染器**（SVG / Canvas2D / WebGL），同一份与渲染器无关的几何指令集由三个后端各自消费（来源：`genart-runtime/README.md`）；
- **指纹 = SHA256(规范化 JSON)**：键字典序 canonical JSON + 纯 JS 同步 SHA-256，浏览器与 Node 走同一份指纹代码，同输入跨环境逐字节同图（G3 门禁：同渲染器双次渲染逐字节全等）（来源：`genart-runtime/README.md`）；
- **G1–G7 七道质量门禁**：格式与指纹、复现性、跨渲染器一致性（SVG vs Canvas 失配率实测 0）、对比度地板、越界检查、版本兼容。当前 34 包门禁全过，且 4 个故意构造的坏作品（隐身画、越界圆、超前版本、静态算法声明 animation）全部被正确筛掉（来源：`genart-runtime/examples/m0-report.json`，gates 数组 34 项，allPass=true）；
- 所有随机性来自 seed 派生的确定性 PRNG，禁止 `Math.random()` 与 `Date`——这是"同输入同图"能成立的前提。

### 第 2 层 · text2skeleton：语义层

LLM 把文本翻译成 `skeleton/1` 骨架 JSON：单主体构图，1..200 个**有序**部件（顺序即层叠关系）× 12 个风格槽位（来源：`text2skeleton/README.md`）。工程亮点：

- **prompt 模板是核心资产**：schema 规则 + role 槽位表 + 三条几何守则 + few-shot。v2 版针对失败模式加入「8×8 网格估算法 / 外接圆出界自查清单 / 字段白名单」——v1 三轮耗尽的"橘猫"在 v2 下 1 轮通过（来源：`text2skeleton/docs/real-endpoint-verification.md`）；
- **校验双保险**：ajv（JSON Schema draft-07）做结构预验 → genart `validateSkeleton` 做数值深校验。后者直接复用上游运行时的单一真源实现，不复制代码，闭环不可能产出非法参数；
- **≤3 轮温度收紧重试**：校验失败时把结构化错误回喂给 LLM，温度 0.7→0.4→0.2 逐轮收紧（来源：`text2skeleton/README.md`）。

### 第 3 层 · eval-loop：评估环

VLM 双维度评分 → patch 回调 → 确定性毫秒级重渲染，把"大概像"修到"像"。工程亮点：

- **双维度评分**：`form`（形态完整）与 `consistency`（描述一致）分开打分。v1 单分标尺曾把"描述字面不一致"错扣进形态分（圆头 vs 方头机器人），导致 VLM 系统性严于人工；拆维后 form 维与人工标尺 ±1 一致率从 5/9 修到 9/9（来源：`text2skeleton/docs/real-endpoint-verification.md`）；
- **六类 patch 操作**：move / resize / recolor / add / remove / replace，反馈必须指向 part + 可执行字段（白名单：椭圆部件 cx/cy/rx/ry、线条部件 width），禁止自由文本直通（来源：`eval-loop/README.md`、`eval-loop/src/prompt-critic.js`）；
- **闭环不出非法 params**：patch 合并后必须整体过深校验，非法 delta、幽灵部件、字段不适用全部拒绝回退；同签名建议只执行一次（防抖动循环）；最多 3 轮，不收敛则交最优一轮，每轮留痕、每轮指纹唯一（来源：`eval-loop/README.md`）。
- **为什么这个环特别便宜**：每轮迭代是改参数重渲染（毫秒级、确定性），不是重新扩散采样（秒级、随机）。评估环的边际成本接近于零，质量放大不需要付出扩散模型那种逐轮采样的时间代价。

### 多主体

规划器把"左边一只猫右边一个雪人"拆成主体数组，`skeleton-combo` 算法并排渲染，每个主体独立子随机流选色，主体顺序进指纹。

## 四、验证数据（全部来自真实产物）

| 指标 | 数值 | 来源 |
|---|---|---|
| 真实 OpenAI 兼容端点语义层验收 | **7/9 通过**（口径 ≥6/9 达标） | `text2skeleton/docs/real-endpoint-verification.md` |
| VLM form 维 ±1 人工一致率 | **9/9**（口径 ≥8/9 达标） | 同上 |
| 真实 LLM + 真实 VLM 全链路 e2e | 1 轮达标（7/10 分交付，指纹 sha256:219b53d3…） | 同上 |
| genart-runtime 测试 | 130 项全绿（实测 `npm test`） | `genart-runtime/` |
| text2skeleton 测试 | 36 项全绿（实测 `npm test`） | `text2skeleton/` |
| eval-loop 测试 | 44 项全绿（实测 `npm test`） | `eval-loop/` |
| 门禁作品包 | 34 包全过，坏作品筛查 4/4 命中 | `genart-runtime/examples/m0-report.json` |
| 闭环演示 | mock critic 编排 5 分 → patch(head.cy+20) → 8 分，2 轮收敛 | `eval-loop/output/loop/loop-1796136153484-42/report.json` |

## 五、边界与诚实声明

这条链路不回避自己的边界：

- **小模型的几何精度是当前上限**。真实端点验收的 9 条中 2 条失败（茶杯、蘑菇的椭圆外接圆出界），v2 prompt 消除了字段混淆类失败，但坐标估算类失败 prompt 只能缓解不能根治——兜底靠重试循环，保证失败时不产出非法作品，而不是保证一定成功（来源：`text2skeleton/docs/real-endpoint-verification.md`）；
- **配色不做语义**。"橘猫"的"橘"不由 LLM 决定，由 seed + 调色板决定。同骨架异 seed = 同形异色。这是刻意的设计取舍：语义与风格解耦，才能让指纹稳定、让修改可归因；
- **只承诺单主体/多主体扁平插画**，写实照片不是目标；field 白名单暂不含 polygon 逐点编辑，表达力升级走 schema 扩展、不动闭环骨架（来源：`eval-loop/README.md`）。

## 六、仓库

三个仓库均已公开，任何 OpenAI 兼容端点 + 密钥即可复现全部实验：

- [github.com/xyykmkefke/genart-runtime](https://github.com/xyykmkefke/genart-runtime) — 渲染与身份层
- [github.com/xyykmkefke/text2skeleton](https://github.com/xyykmkefke/text2skeleton) — 语义层
- [github.com/xyykmkefke/eval-loop](https://github.com/xyykmkefke/eval-loop) — 评估环

每张图都可复现，每次修改都可归因——当生成变得可验证，它才第一次成为可审计、可信赖的资产。

---

*数字核对说明：文中测试数为写作时（2026-12-02）实测；genart-runtime 后续已增至 130 项（以 README 为准），其余两仓计数以各自 README 为准。*
