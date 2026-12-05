/**
 * 作品包 .art.json 的构建、规范化与指纹。
 *
 * 指纹口径（立项方案 §3.2）：对 {seed, algorithm, params, render} 规范化后取 SHA256。
 * 规范化 = 键按字典序排序的紧凑 JSON（无空格），杜绝键序差异导致指纹漂移。
 * 哈希用纯 JS 同步实现（src/hash.js），Node 与浏览器共用同一份代码——
 * 这是画廊单文件化（M3）的前提。
 */
import { sha256Hex } from "./hash.js";
import { getAlgorithm } from "./algorithms/index.js";

export const FORMAT = "genart/1";

/** 规范化序列化：键字典序、无空格、不换行。 */
export function canonicalJSON(obj) {
  return JSON.stringify(sortKeys(obj));
}

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, val]) => [k, sortKeys(val)])
    );
  }
  return v;
}

/** 计算指纹。animation 缺省时不参与（与旧包指纹兼容），存在时纳入。 */
export function fingerprintOf(input) {
  // 公开 API：null/undefined/数组旧实现抛裸 destructure TypeError。
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error(`fingerprintOf: 参数必须是对象，收到 ${JSON.stringify(input)}`);
  }
  const { seed, algorithm, params, render, animation } = input;
  const core = { seed, algorithm, params, render };
  if (animation !== undefined) core.animation = animation;
  return `sha256:${sha256Hex(canonicalJSON(core))}`;
}

/** animation 声明校验（时序扩展，见 spec/genart-animation-spec.md）。 */
export function validateAnimation(animation) {
  if (animation === undefined) return { ok: true, errors: [] };
  const errors = [];
  if (typeof animation !== "object" || animation === null) {
    return { ok: false, errors: ["animation 必须是对象"] };
  }
  const { fps, frames } = animation;
  if (!Number.isInteger(fps) || fps < 2 || fps > 60) {
    errors.push(`animation.fps 必须是 [2, 60] 内的整数，收到 ${JSON.stringify(fps)}`);
  }
  if (!Number.isInteger(frames) || frames < 2 || frames > 3600) {
    errors.push(`animation.frames 必须是 [2, 3600] 内的整数，收到 ${JSON.stringify(frames)}`);
  }
  const unknown = Object.keys(animation).filter((k) => k !== "fps" && k !== "frames");
  if (unknown.length > 0) errors.push(`animation 存在未定义的字段: ${unknown.join(", ")}`);
  return { ok: errors.length === 0, errors };
}

/**
 * 从原始字段构建完整作品包。
 * @param {object} opts { seed, algorithm? (id，默认 radial-petals), params, render: {target,width,height}, animation? {fps,frames} }
 */
export function buildPackage(options) {
  // 公开 API：null/undefined/数组入参旧实现抛裸 destructure TypeError，看不出调用参数。
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    throw new Error(`buildPackage: options 必须是对象，收到 ${JSON.stringify(options)}`);
  }
  const { seed, algorithm: algorithmId = "radial-petals", params, render, animation } = options;
  // seed 上界与 spec/genart-1.schema.json 对齐（0–4294967295）。超过 32 位的数会被
  // mulberry32 的 >>>0 截断：声明的 seed 与实际随机流不一致，且产出包过不了自家 schema。
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new Error(`seed 必须是 [0, 4294967295] 内的整数，收到 ${JSON.stringify(seed)}`);
  }
  if (!render || (render.target !== "svg" && render.target !== "canvas" && render.target !== "webgl")) {
    throw new Error(`render.target 必须是 svg/canvas/webgl，收到 ${JSON.stringify(render?.target)}`);
  }
  // 尺寸上界同样与 schema 对齐：schema 限 1–16384，之前只挡了 ≤0，
  // buildPackage 能产出 validate-package 自己会拒绝的包。
  const dimOk = (v) => Number.isInteger(v) && v > 0 && v <= 16384;
  if (!dimOk(render.width) || !dimOk(render.height)) {
    throw new Error(`render 尺寸必须是 [1, 16384] 内的整数，收到 ${JSON.stringify({ width: render.width, height: render.height })}`);
  }
  const animCheck = validateAnimation(animation);
  if (!animCheck.ok) {
    throw new Error(`animation 声明非法: ${animCheck.errors.join("; ")}`);
  }
  const algo = getAlgorithm(algorithmId);
  if (animation !== undefined && typeof algo.generateFrame !== "function") {
    throw new Error(`算法 "${algorithmId}" 未实现 generateFrame，不能声明 animation`);
  }
  const cleanParams = algo.validateParams(params ?? {});
  const pack = {
    format: FORMAT,
    id: `urn:art:${algo.ALGORITHM.id.replace(/[^a-z0-9]/g, "")}-${seed}`,
    seed,
    // 只写 spec/genart-1.schema.json 允许的 {id, version}：算法模块的 ALGORITHM 可以带
    // 展示名等元数据，但它们是运行时元数据，不能进包（schema additionalProperties:false，
    // 且 algorithm 参与指纹——写进去会让作品包过不了自家 schema）。
    algorithm: { id: algo.ALGORITHM.id, version: algo.ALGORITHM.version },
    params: cleanParams,
    render: { target: render.target, width: render.width, height: render.height },
  };
  if (animation !== undefined) pack.animation = { fps: animation.fps, frames: animation.frames };
  pack.fingerprint = fingerprintOf(pack);
  return pack;
}

/** 校验一份已存在的作品包（G1/G2 的执行体）。 */
export function verifyPackage(pack) {
  // 公开 API：null/undefined/数组入参旧实现读 pack.format 抛裸 TypeError；
  // 校验器应返回报告而不是崩溃。
  if (!pack || typeof pack !== "object" || Array.isArray(pack)) {
    return { ok: false, errors: ["pack 必须是对象"] };
  }
  const errors = [];
  if (pack.format !== FORMAT) errors.push(`format 应为 ${FORMAT}，收到 ${JSON.stringify(pack.format)}`);
  for (const key of ["id", "seed", "algorithm", "params", "render", "fingerprint"]) {
    if (pack[key] === undefined) errors.push(`缺少必需字段 ${key}`);
  }
  if (errors.length > 0) return { ok: false, errors };

  // 字段存在不等于可渲染：类型/范围必须与 spec/genart-1.schema.json 对齐，否则
  // G2 会放行"指纹自洽但渲染必崩/静默降级"的包（seed 字符串会被 PRNG >>>0 变 0）。
  if (!Number.isInteger(pack.seed) || pack.seed < 0 || pack.seed > 0xffffffff) {
    errors.push(`seed 必须是 [0, 4294967295] 内的整数，收到 ${JSON.stringify(pack.seed)}`);
  }
  const alg = pack.algorithm;
  if (!alg || typeof alg !== "object" || typeof alg.id !== "string" || alg.id.length === 0) {
    errors.push(`algorithm.id 必须是非空字符串，收到 ${JSON.stringify(alg?.id)}`);
  }
  if (!alg || typeof alg.version !== "string" || !/^\d+\.\d+\.\d+$/.test(alg.version)) {
    errors.push(`algorithm.version 必须是语义化版本，收到 ${JSON.stringify(alg?.version)}`);
  }
  const r = pack.render;
  if (!r || typeof r !== "object") {
    errors.push("render 必须是对象");
  } else {
    if (!["svg", "canvas", "webgl"].includes(r.target)) {
      errors.push(`render.target 必须是 svg/canvas/webgl，收到 ${JSON.stringify(r.target)}`);
    }
    for (const k of ["width", "height"]) {
      if (!Number.isInteger(r[k]) || r[k] <= 0 || r[k] > 16384) {
        errors.push(`render.${k} 必须是 [1, 16384] 内的整数，收到 ${JSON.stringify(r[k])}`);
      }
    }
  }
  if (!pack.params || typeof pack.params !== "object" || Array.isArray(pack.params)) {
    errors.push("params 必须是对象");
  }
  // id 在 schema 里是 minLength 1 的字符串；algorithm.id pattern 见 schema。
  if (typeof pack.id !== "string" || pack.id.length === 0) {
    errors.push(`id 必须是非空字符串，收到 ${JSON.stringify(pack.id)}`);
  }
  if (alg && typeof alg.id === "string" && !/^[a-z0-9][a-z0-9-]*$/.test(alg.id)) {
    errors.push(`algorithm.id 必须匹配 ^[a-z0-9][a-z0-9-]*$，收到 ${JSON.stringify(alg.id)}`);
  }
  if (errors.length > 0) return { ok: false, errors };

  const animCheck = validateAnimation(pack.animation);
  if (!animCheck.ok) return { ok: false, errors: animCheck.errors };

  // G1：运行时必须拒绝未注册算法；带 animation 的包必须由实现了 generateFrame 的算法渲染
  // （spec §4 组合矩阵）。否则包能通过结构与指纹校验，直到 renderFrame 才抛错。
  let algo;
  try {
    algo = getAlgorithm(alg.id);
  } catch (e) {
    return { ok: false, errors: [e.message] };
  }
  if (pack.animation !== undefined && typeof algo.generateFrame !== "function") {
    return { ok: false, errors: [`算法 "${alg.id}" 未实现 generateFrame，不能声明 animation`] };
  }

  let fp;
  try {
    fp = fingerprintOf(pack);
  } catch (e) {
    return { ok: false, errors: [`指纹计算失败: ${e.message}`] };
  }
  if (fp !== pack.fingerprint) {
    return { ok: false, errors: [`G2 指纹不一致: 包内 ${pack.fingerprint}，重算 ${fp}`] };
  }
  return { ok: true, errors: [] };
}
