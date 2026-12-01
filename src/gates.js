/**
 * 门禁比较原语（M0：G3 复现一致 / G4 跨渲染一致）。
 *
 * 口径（立项方案 §4.1）：SVG 与 Canvas 抗锯齿/曲线采样不同，逐像素全等做不到，
 * G4 采用"采样点误差阈值"而非严格相等——这是诚实的口径，报告里如实给数字。
 */

/** RGBA 缓冲逐字节比较（用于 G3：同渲染器两次渲染必须完全一致）。 */
export function exactCompare(a, b) {
  if (a.length !== b.length) return { identical: false, diffBytes: -1 };
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) diff++;
  }
  return { identical: diff === 0, diffBytes: diff };
}

/**
 * 采样点比较（用于 G4：SVG 光栅 vs Canvas 光栅）。
 * @param {Uint8Array|Buffer} a RGBA 像素缓冲（width*height*4）
 * @param {Uint8Array|Buffer} b 同尺寸 RGBA 缓冲
 * @param {object} opts { width, height, stride=4, maxDelta=24 }
 *   stride : 采样步长（每 stride 像素取一个采样点，两轴同）
 *   maxDelta: 判定"不一致"的单采样点 RGB 欧氏距离阈值（0-441）
 * @returns {{samples:number, mismatched:number, rate:number, maxSeen:number}}
 */
export function sampleCompare(a, b, { width, height, stride = 4, maxDelta = 24 } = {}) {
  if (a.length !== b.length) throw new Error(`像素缓冲尺寸不一致: ${a.length} vs ${b.length}`);
  if (a.length !== width * height * 4) throw new Error(`缓冲长度与 width/height 不匹配`);
  let samples = 0;
  let mismatched = 0;
  let maxSeen = 0;
  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      const i = (y * width + x) * 4;
      const dr = a[i] - b[i];
      const dg = a[i + 1] - b[i + 1];
      const db = a[i + 2] - b[i + 2];
      // 距离按 RGB 算；alpha 两边都应是 255（背景铺满），若不同直接算不一致
      const dAlpha = a[i + 3] !== b[i + 3] ? 255 : 0;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db + dAlpha * dAlpha);
      samples++;
      if (dist > maxSeen) maxSeen = dist;
      if (dist > maxDelta) mismatched++;
    }
  }
  return { samples, mismatched, rate: mismatched / samples, maxSeen };
}
