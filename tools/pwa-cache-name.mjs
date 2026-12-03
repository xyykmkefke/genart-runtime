/**
 * PWA 缓存名：由预缓存资产内容派生。
 *
 * 为什么不用常量版本号：Service Worker 的更新判定只看 sw.js 字节是否变化。若 CACHE
 * 名固定，重建后 runtime.js/index.html 变了但 sw.js 一字不差，浏览器不会触发 install，
 * 已安装的 PWA 会永远读旧缓存。把资产内容哈希写进 CACHE 名，任一资产变化都会让
 * sw.js 变化并触发更新。
 */
import { createHash } from "node:crypto";

const TEXT_ASSET = /\.(html|js|mjs|json|webmanifest|css|txt)$/i;

/**
 * 文本资产先规范化成 LF 再哈希：Git 的 core.autocrlf 会让同一提交在不同检出/平台上
 * 呈现不同行尾，直接哈希原始字节会让缓存名依赖环境（构建时与测试/CI 不一致）。
 * 二进制（图标）保持原样。
 */
function canonicalBytes(path, bytes) {
  return TEXT_ASSET.test(path) ? Buffer.from(bytes.toString("utf8").replace(/\r\n/g, "\n"), "utf8") : bytes;
}

/**
 * @param {{path: string, bytes: Buffer|string}[]} files 预缓存资产（顺序无关，内部按 path 排序）
 * @returns {string} 形如 "genart-pwa-1a2b3c4d"
 */
export function pwaCacheName(files) {
  const h = createHash("sha256");
  for (const f of [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    h.update(f.path);
    h.update("\0");
    h.update(canonicalBytes(f.path, f.bytes));
    h.update("\0");
  }
  return `genart-pwa-${h.digest("hex").slice(0, 8)}`;
}