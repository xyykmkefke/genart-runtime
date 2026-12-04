/**
 * push_via_api 的树条目解析与阈值校验（纯函数，便于离线测试）。
 *
 * Git Data API 的 tree 条目 mode 决定远端 checkout 出的文件权限；写死 100644 会丢
 * 可执行位。符号链接（120000）在本工具里无法安全表达（readFileSync 会跟随链接，可能
 * 把仓库外内容推上去），必须显式拒绝。单文件上限避免把超大文件整段 base64 内联进
 * gh 参数。
 */
export const MAX_BLOB_BYTES = 8 * 1024 * 1024;

const LS_FILES_LINE = /^(\d{6}) ([0-9a-f]+) (\d)\t(.+)$/;

/**
 * 解析 `git ls-files -s` 输出为可直接用于 Git Data API 的条目。
 * @param {string} stdout
 * @returns {{path: string, mode: "100644"|"100755"}[]}
 */
export function treeEntriesFromLsFiles(stdout) {
  const entries = [];
  for (const line of String(stdout).split(/\r?\n/)) {
    if (!line) continue;
    const m = LS_FILES_LINE.exec(line);
    if (!m) throw new Error(`push_via_api: 无法解析 git ls-files -s 行: ${JSON.stringify(line)}`);
    const [, mode, , , rawPath] = m;
    const path = rawPath.split("\\").join("/");
    if (mode === "120000") throw new Error(`push_via_api: 不支持符号链接（120000）: ${path}`);
    if (mode !== "100644" && mode !== "100755") {
      throw new Error(`push_via_api: 不支持的文件模式 ${mode}: ${path}（仅 100644/100755）`);
    }
    entries.push({ path, mode });
  }
  return entries;
}

/** 单文件大小上限校验（GitHub 单 blob 也有硬上限，这里取更保守的 8MiB）。 */
export function assertBlobSize(path, size) {
  if (!Number.isFinite(size) || size < 0) throw new Error(`push_via_api: 文件大小非法: ${path} (${size})`);
  if (size > MAX_BLOB_BYTES) {
    throw new Error(`push_via_api: 文件过大 ${size} > ${MAX_BLOB_BYTES} 字节: ${path}`);
  }
}
