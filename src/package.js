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

/** 计算指纹。 */
export function fingerprintOf({ seed, algorithm, params, render }) {
  return `sha256:${sha256Hex(canonicalJSON({ seed, algorithm, params, render }))}`;
}

/**
 * 从原始字段构建完整作品包。
 * @param {object} opts { seed, algorithm? (id，默认 radial-petals), params, render: {target,width,height} }
 */
export function buildPackage({ seed, algorithm: algorithmId = "radial-petals", params, render }) {
  if (!Number.isInteger(seed) || seed < 0) {
    throw new Error(`seed 必须是非负整数，收到 ${JSON.stringify(seed)}`);
  }
  if (!render || (render.target !== "svg" && render.target !== "canvas" && render.target !== "webgl")) {
    throw new Error(`render.target 必须是 svg/canvas/webgl，收到 ${JSON.stringify(render?.target)}`);
  }
  if (!Number.isInteger(render.width) || !Number.isInteger(render.height) || render.width <= 0 || render.height <= 0) {
    throw new Error(`render 尺寸必须是正整数`);
  }
  const algo = getAlgorithm(algorithmId);
  const cleanParams = algo.validateParams(params ?? {});
  const pack = {
    format: FORMAT,
    id: `urn:art:${algo.ALGORITHM.id.replace(/[^a-z0-9]/g, "")}-${seed}`,
    seed,
    algorithm: { ...algo.ALGORITHM },
    params: cleanParams,
    render: { target: render.target, width: render.width, height: render.height },
  };
  pack.fingerprint = fingerprintOf(pack);
  return pack;
}

/** 校验一份已存在的作品包（G1/G2 的执行体）。 */
export function verifyPackage(pack) {
  const errors = [];
  if (pack.format !== FORMAT) errors.push(`format 应为 ${FORMAT}，收到 ${JSON.stringify(pack.format)}`);
  for (const key of ["id", "seed", "algorithm", "params", "render", "fingerprint"]) {
    if (pack[key] === undefined) errors.push(`缺少必需字段 ${key}`);
  }
  if (errors.length > 0) return { ok: false, errors };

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
