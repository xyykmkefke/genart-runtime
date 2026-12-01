/** 算法共用小工具。 */

/** 坐标统一保留 4 位小数，保证 SVG 序列化与数值路径完全一致。 */
export function round4(v) {
  return Math.round(v * 10000) / 10000;
}

/** 全画布背景矩形（polygon 四点）。 */
export function backgroundRect(color, width, height) {
  return {
    op: "polygon",
    points: [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height },
    ],
    fill: color,
  };
}
