/**
 * Git Data API 兜底推送（git-over-HTTPS 本机不通时用；gh 走自己的通道）。
 * 用法: node tools/push_via_api.mjs <owner/repo> <branch> "<commit message>"
 * 前提: gh 已登录；远端分支不存在（空仓库或新分支）。
 */
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { treeEntriesFromLsFiles, assertBlobSize } from "./push-tree.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const [repo, branch = "master", ...msgParts] = process.argv.slice(2);
if (!repo || msgParts.length === 0) {
  console.error('用法: node tools/push_via_api.mjs <owner/repo> <branch> "<commit message>"');
  process.exit(1);
}
const message = msgParts.join(" ");

const gh = (path, body, method) =>
  JSON.parse(
    execFileSync("gh", ["api", `repos/${repo}/git/${path}`, ...(body ? ["--input", "-"] : []), ...(method ? ["-X", method] : [])], {
      input: body ? JSON.stringify(body) : undefined,
      maxBuffer: 64 * 1024 * 1024,
      encoding: "utf8",
    })
  );

/**
 * 只把 404 当作「分支不存在」。
 * gh 的错误文本形如 "gh: Not Found (HTTP 404)"；网络拒绝/401/限流/5xx 绝不能算，
 * 否则 bootstrap 会对真实仓库产生意外提交。
 */
function isNotFound(err) {
  const text = `${err?.stderr ?? ""}\n${err?.stdout ?? ""}\n${err?.message ?? ""}`;
  return /HTTP 404|Not Found/i.test(text);
}

// —— 空仓库解锁：Git Data API 对无 commit 仓库 404，先经 contents API 放占位文件 ——
let head = null;
try {
  head = gh(`ref/heads/${branch}`).object.sha;
} catch (err) {
  if (!isNotFound(err)) {
    // gh 会把 GH_DEBUG 的请求日志也写进 stderr，取最后一条非空行才是真正的失败原因。
    const lines = String(err?.stderr || err?.message || err).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const detail = lines.at(-1) ?? String(err?.message || err);
    console.error(`push_via_api: 读取 ref 失败且不是 404，终止（不 bootstrap）: ${detail}`);
    process.exit(1);
  }
  const { commit } = JSON.parse(
    execFileSync(
      "gh",
      ["api", `repos/${repo}/contents/.github/bootstrap.txt`, "--input", "-"],
      { input: JSON.stringify({ message: "bootstrap: unlock git data api", content: Buffer.from("bootstrap\n").toString("base64"), branch }), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }
    )
  );
  head = commit.sha;
  console.log(`bootstrap commit ${head}`);
}

// ls-files -s 带上 mode：可执行位要保留，符号链接必须拒绝（见 push-tree.mjs）。
const lsFiles = execFileSync("git", ["-c", "core.quotepath=false", "ls-files", "-s"], { cwd: ROOT, encoding: "utf8" });
const entries = treeEntriesFromLsFiles(lsFiles);
console.log(`push_via_api: ${entries.length} 个文件 → ${repo}@${branch}`);

const tree = [];
for (const { path, mode } of entries) {
  const abs = join(ROOT, path);
  assertBlobSize(path, statSync(abs).size);
  const content = readFileSync(abs).toString("base64");
  const { sha } = gh("blobs", { content, encoding: "base64" });
  tree.push({ path, mode, type: "blob", sha });
  process.stdout.write(`  blob ${path} ✓\n`);
}

const { sha: treeSha } = gh("trees", { tree });
console.log(`tree ${treeSha}`);
const { sha: commitSha, ...meta } = gh("commits", { message, tree: treeSha, parents: head ? [head] : [] });
console.log(`commit ${commitSha} (${meta.commit?.author?.name})`);
if (head) {
  gh(`refs/heads/${branch}`, { sha: commitSha, force: false }, "PATCH");
} else {
  gh("refs", { ref: `refs/heads/${branch}`, sha: commitSha });
}
console.log(`ref refs/heads/${branch} → ${commitSha}`);
console.log("done ✓");
