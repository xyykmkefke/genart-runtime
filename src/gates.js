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
 * 盒模糊（可分离，边界 clamp）——AA 不敏感比对的前置步骤。
 *
 * 背景：细线条（1-2px 描边）的亚像素抗锯齿落点在 resvg 与 Canvas 间天然不同，
 * 逐点硬比对会把"两条都是合法光栅化结果"误判为不一致（实测 flow-field 严格
 * 误差率 16%-41%）。标准解法（同 pixelmatch 排除 AA 像素的思路）：比对前对双方
 * 做小半径模糊，抹掉亚像素位移、只留结构性差异。
 * @param {Uint8Array|Buffer} pixels RGBA
 * @param {number} width
 * @param {number} height
 * @param {number} radius 模糊半径（≥1）
 * @returns {Uint8Array} 新缓冲
 */
export function boxBlurRGBA(pixels, width, height, radius) {
  if (!Number.isInteger(radius) || radius < 1) throw new Error("radius 必须是 ≥1 的整数");
  const tmp = new Float64Array(width * height * 4);
  const out = new Uint8Array(width * height * 4);
  const win = radius * 2 + 1;

  // 水平
  for (let y = 0; y < height; y++) {
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) {
        const x = Math.min(width - 1, Math.max(0, k));
        sum += pixels[(y * width + x) * 4 + c];
      }
      for (let x = 0; x < width; x++) {
        tmp[(y * width + x) * 4 + c] = sum / win;
        const xOut = Math.min(width - 1, x + radius + 1);
        const xIn = Math.max(0, x - radius);
        sum += pixels[(y * width + xOut) * 4 + c] - pixels[(y * width + xIn) * 4 + c];
      }
    }
  }
  // 垂直
  for (let x = 0; x < width; x++) {
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) {
        const y = Math.min(height - 1, Math.max(0, k));
        sum += tmp[(y * width + x) * 4 + c];
      }
      for (let y = 0; y < height; y++) {
        out[(y * width + x) * 4 + c] = Math.round(sum / win);
        const yOut = Math.min(height - 1, y + radius + 1);
        const yIn = Math.max(0, y - radius);
        sum += tmp[(yOut * width + x) * 4 + c] - tmp[(yIn * width + x) * 4 + c];
      }
    }
  }
  return out;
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
