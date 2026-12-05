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
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error(`boxBlurRGBA: width/height 必须是正整数，收到 ${JSON.stringify({ width, height })}`);
  }
  if (!pixels || pixels.length !== width * height * 4) {
    throw new Error(`boxBlurRGBA: 像素缓冲长度必须是 ${width}×${height}×4，收到 ${pixels?.length}`);
  }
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
export function sampleCompare(a, b, options = {}) {
  // 公开 API：options 传 null / 缓冲传 null 时旧实现抛裸 destructure / length TypeError。
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    throw new Error(`sampleCompare: options 必须是对象，收到 ${JSON.stringify(options)}`);
  }
  const { width, height, stride = 4, maxDelta = 24 } = options;
  // stride=0 会让下面的 for 原地死循环；负数/非整数会静默产生 0 个采样（rate=NaN）。
  if (!Number.isInteger(stride) || stride < 1) {
    throw new Error(`sampleCompare: stride 必须是 ≥1 的整数，收到 ${JSON.stringify(stride)}`);
  }
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error(`sampleCompare: width/height 必须是正整数，收到 ${JSON.stringify({ width, height })}`);
  }
  if (!a || !b || typeof a.length !== "number" || typeof b.length !== "number") {
    throw new Error("sampleCompare: a/b 必须是像素缓冲（Uint8Array 或数组）");
  }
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

/* ============================================================
 * G5 配色对比度 / G6 不越界 / G7 版本兼容（M2 新增）
 * ============================================================ */

/** WCAG 相对亮度（sRGB 线性化）。 */
export function relativeLuminance(hex) {
  // 非法 hex 会让 parseInt 得到 NaN，亮度/对比度全程 NaN 却不报错；公开 API 必须拦下。
  if (typeof hex !== "string" || !/^#[0-9a-f]{6}$/.test(hex)) {
    throw new Error(`relativeLuminance: 颜色必须是 "#rrggbb"，收到 ${JSON.stringify(hex)}`);
  }
  const c = [0, 1, 2].map((i) => {
    const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** WCAG 对比度（1.0 = 无差别，21.0 = 黑白最大）。 */
export function contrastRatio(hexA, hexB) {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

function hexToRgbBytes(hex) {
  return [0, 1, 2].map((i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16));
}
function rgbBytesToHex([r, g, b]) {
  const h = (v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

/**
 * G5 配色对比度（双层门禁，阈值有实测背书）：
 * - 地板：每个前景色（按 opacity 与背景混合后的"有效色"）对背景的 WCAG
 *   对比度 ≥ floor（默认 1.2）——抓"隐身画"（前景=背景，比例 1.0）。
 * - 结构：≥ strongRatio（默认 3.0，WCAG 1.4.11 非文本 AA）的元素占比 ≥
 *   coverageThreshold（默认 60%）——保证画面整体可读。
 * 依据（2026-12-01 实测）：三个算法的好作品对比度分布 min 1.50–3.06、
 * ≥3 占比 80.1%–100%，即低对比"轻语"笔触是合法美学，绝对 3.0 阈值会错杀；
 * 而故意构造的坏作品（前景=背景）两项全挂。
 */
export function checkContrast(ir, options = {}) {
  // 公开 API：options 传 null 时旧实现读 null.floor 抛裸 TypeError。
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    throw new Error(`checkContrast: options 必须是对象，收到 ${JSON.stringify(options)}`);
  }
  const { floor = 1.2, coverageThreshold = 0.6, strongRatio = 3.0 } = options;
  if (!Array.isArray(ir)) throw new Error(`checkContrast: ir 必须是指令数组，收到 ${JSON.stringify(ir)}`);
  if (ir.length === 0 || ir[0].fill === undefined) {
    return { ok: false, floor, strongRatio, coverageThreshold, minRatio: 0, strongShare: 0, worstColor: null, reason: "缺少背景指令（首指令必须铺背景）" };
  }
  const bg = ir[0].fill;
  let minRatio = Infinity;
  let worstColor = null;
  let strongCount = 0;
  let total = 0;
  for (let i = 1; i < ir.length; i++) {
    const inst = ir[i];
    const a = inst.opacity === undefined ? 1 : inst.opacity;
    // IR 允许 fill 与 stroke 同时存在（§6.2「至少其一」），三个渲染器也都会各画一遍；
    // 只查 fill 会让"描边=背景色"的隐身元素通过地板。两种颜色都要按同一口径评估。
    for (const fg of [inst.fill, inst.stroke]) {
      if (fg === undefined) continue;
      const fb = hexToRgbBytes(fg);
      const bb = hexToRgbBytes(bg);
      const effective = rgbBytesToHex(fb.map((v, j) => v * a + bb[j] * (1 - a)));
      const ratio = contrastRatio(effective, bg);
      total++;
      if (ratio >= strongRatio) strongCount++;
      if (ratio < minRatio) {
        minRatio = ratio;
        worstColor = fg;
      }
    }
  }
  const strongShare = total === 0 ? 0 : strongCount / total;
  const floorOk = minRatio >= floor;
  const coverageOk = strongShare >= coverageThreshold;
  return {
    ok: floorOk && coverageOk,
    floor,
    strongRatio,
    coverageThreshold,
    minRatio: Number(minRatio.toFixed(3)),
    worstColor,
    strongShare: Number(strongShare.toFixed(3)),
    total,
    background: bg,
    floorOk,
    coverageOk,
  };
}

/**
 * G6 不越界：所有几何元素（含描边半宽与圆帽外延）不得超出画布。
 * 容差 aaTolerance 吸收抗锯齿采样边缘（0.5px）。
 */
export function checkBounds(ir, render = {}) {
  // 漏传/传错 render 时所有比较都会对上 undefined/NaN → 静默 ok:true（G6 假阴性）。
  // 公开 API：render 传 null 时旧实现抛裸 destructure TypeError。
  if (!render || typeof render !== "object" || Array.isArray(render)) {
    throw new Error(`checkBounds: render 必须是 {width,height} 对象，收到 ${JSON.stringify(render)}`);
  }
  const { width, height, aaTolerance = 0.5 } = render;
  if (!Array.isArray(ir)) throw new Error(`checkBounds: ir 必须是指令数组，收到 ${JSON.stringify(ir)}`);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`checkBounds: width/height 必须是正数，收到 ${JSON.stringify({ width, height })}`);
  }
  if (!Number.isFinite(aaTolerance) || aaTolerance < 0) {
    throw new Error(`checkBounds: aaTolerance 必须是非负数，收到 ${JSON.stringify(aaTolerance)}`);
  }
  const violations = [];
  // 墨迹从顶点向外延伸 margin（描边半宽），所以顶点允许区间要按 margin 收缩：
  // x ∈ [margin - aaTol, width - margin + aaTol]
  const checkPoint = (x, y, margin, where) => {
    if (x < margin - aaTolerance || x > width - margin + aaTolerance || y < margin - aaTolerance || y > height - margin + aaTolerance) {
      if (violations.length < 5) violations.push({ where, x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), margin: Number(margin.toFixed(2)) });
    }
  };
  ir.forEach((inst, i) => {
    const margin = (inst.stroke_width ?? 0) / 2;
    if (inst.op === "circle") {
      const outer = inst.r + margin;
      checkPoint(inst.cx - outer, inst.cy, 0, `#${i} circle 左界`);
      checkPoint(inst.cx + outer, inst.cy, 0, `#${i} circle 右界`);
      checkPoint(inst.cx, inst.cy - outer, 0, `#${i} circle 上界`);
      checkPoint(inst.cx, inst.cy + outer, 0, `#${i} circle 下界`);
    } else if (inst.op === "polygon") {
      for (const p of inst.points) checkPoint(p.x, p.y, margin, `#${i} polygon 顶点`);
    } else if (inst.op === "path") {
      // 墨迹外延不只在顶点处等于半宽：
      // - square 线帽在端点沿切线外延半宽，角点距端点 √2·半宽；
      // - Q 曲线弧身可能比两端点更外，控制点出界时整段墨迹可能越界。
      // 旧实现只查段端点、按半宽收缩，两类越界都能漏过（G6 假阴性）。
      const capMargin = inst.linecap === "square" && inst.closed !== true ? margin * Math.SQRT2 : margin;
      let prev = null;
      for (let k = 0; k < inst.segments.length; k++) {
        const s = inst.segments[k];
        const isCap = inst.closed !== true && (k === 0 || k === inst.segments.length - 1);
        checkPoint(s.x, s.y, isCap ? capMargin : margin, `#${i} path 顶点`);
        if (s.c === "Q" && prev) {
          // t=1/8..7/8 采样弧身；贝塞尔曲线在控制点与端点凸包内，采样点即实际墨迹。
          for (let q = 1; q <= 7; q++) {
            const t = q / 8;
            const mt = 1 - t;
            checkPoint(
              mt * mt * prev.x + 2 * mt * t * s.cx + t * t * s.x,
              mt * mt * prev.y + 2 * mt * t * s.cy + t * t * s.y,
              margin,
              `#${i} path 曲线`
            );
          }
        }
        prev = { x: s.x, y: s.y };
      }
    }
  });
  return { ok: violations.length === 0, checked: ir.length, violations, tolerance: aaTolerance };
}

/**
 * G7 版本兼容：作品包声明的算法版本与运行时注册表版本主版本号一致即兼容
 * （genart/1 兼容承诺：同主版本内字段只增不改）。
 */
export function checkVersionCompat(pack, runtimeVersion) {
  const pv = pack.algorithm?.version;
  if (typeof pv !== "string" || !/^\d+\.\d+\.\d+$/.test(pv)) {
    return { ok: false, packVersion: pv, runtimeVersion, reason: "包内 algorithm.version 缺失或非 semver" };
  }
  if (typeof runtimeVersion !== "string" || !/^\d+\.\d+\.\d+$/.test(runtimeVersion)) {
    return { ok: false, packVersion: pv, runtimeVersion, reason: "运行时版本声明非法" };
  }
  const pMajor = Number(pv.split(".")[0]);
  const rMajor = Number(runtimeVersion.split(".")[0]);
  const ok = pMajor === rMajor;
  return { ok, packVersion: pv, runtimeVersion, reason: ok ? null : `主版本不兼容: 包 ${pMajor}.x vs 运行时 ${rMajor}.x` };
}
