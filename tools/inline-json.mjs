/**
 * 把数据序列化后安全地嵌进 HTML 的 <script>。
 *
 * 只转义 "<" 不够：ES2018 及更早的引擎把裸 U+2028/U+2029 当行终止符，字符串字面量
 * 里出现会直接 SyntaxError，整段内联脚本（画廊运行时）失效。数据来自作品包里的自由
 * 文本（骨架 id 等），必须按 JS 字符串可接受的形式转义。
 */
export function escapeInlineJSON(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
