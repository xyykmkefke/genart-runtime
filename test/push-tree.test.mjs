import { test } from "node:test";
import assert from "node:assert/strict";

import { treeEntriesFromLsFiles, assertBlobSize, MAX_BLOB_BYTES } from "../tools/push-tree.mjs";

test("ls-files -s 解析：保留可执行位并统一路径分隔符", () => {
  // 回归：旧实现写死 mode 100644，100755 的文件推送后会丢可执行位。
  const out = ["100644 aaaa1111 0\tsrc/a.js", "100755 bbbb2222 0\tbin/run.sh", "100644 cccc3333 0\tsrc\\win.js", ""].join("\n");
  assert.deepEqual(treeEntriesFromLsFiles(out), [
    { path: "src/a.js", mode: "100644" },
    { path: "bin/run.sh", mode: "100755" },
    { path: "src/win.js", mode: "100644" },
  ]);
});

test("ls-files -s 解析：符号链接与未知模式必须拒绝", () => {
  // 回归：readFileSync 会跟随 symlink，旧实现可能把仓库外内容当普通 blob 推上去。
  assert.throws(() => treeEntriesFromLsFiles("120000 aaaa1111 0\tlink"), /符号链接/);
  assert.throws(() => treeEntriesFromLsFiles("100664 aaaa1111 0\tweird"), /不支持的文件模式/);
  assert.throws(() => treeEntriesFromLsFiles("not a ls-files line"), /无法解析/);
});

test("单文件大小上限：8MiB 边界与非法值", () => {
  // 回归：旧实现把整文件 base64 内联进 gh 参数，无上限。
  assert.doesNotThrow(() => assertBlobSize("ok.bin", MAX_BLOB_BYTES));
  assert.throws(() => assertBlobSize("big.bin", MAX_BLOB_BYTES + 1), /文件过大/);
  assert.throws(() => assertBlobSize("bad.bin", -1), /大小非法/);
  assert.throws(() => assertBlobSize("bad.bin", NaN), /大小非法/);
});