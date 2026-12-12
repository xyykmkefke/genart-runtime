/**
 * 渲染器 WebGL —— 消费同一份 IR（与 svg.js / canvas.js 同契约）。
 *
 * 实现要点（M2/M4）：
 * - 上下文跨环境：浏览器用原生 WebGL（canvas.getContext），Node 用 headless-gl（动态 import）；
 * - 几何全部三角化后走 TRIANGLES：圆 = 三角扇（64 段）；多边形/闭合 path = 耳切三角化；
 *   描边 = 段四边形 + 关节小圆扇（8 段，近似渲染）；
 * - **元素级 alpha 语义（M4 修正）**：描边三角化内部自重叠（关节扇叠四边形、弯折内侧重叠），
 *   直接 SRC_ALPHA 混合会把同一元素的同一像素涂多次（粗描边中心线 alpha 被平方），
 *   与 SVG/Canvas 的元素级原子合成语义不一致。改用模板两遍法：先关颜色写描边几何
 *   的覆盖掩码到模板缓冲，再用全屏四边形按掩码单次 alpha 合成；
 * - **linecap 语义（M4 补齐）**：butt 平头（默认）、round 圆帽、square 方帽（延伸半宽）；
 * - 透明度 = SRC_ALPHA/ONE_MINUS_SRC_ALPHA 混合（与 Canvas globalAlpha 同语义）；
 * - 按立项方案风险表，WebGL 是“近似渲染”：MSAA 在 headless 环境不可靠，边缘 AA 与
 *   SVG/Canvas 天然不同，门禁对 WebGL 放宽阈值并在报告中标注 approximate。
 * - readPixels 行序自底向上，输出前垂直翻转回图像惯例（行 0 = 顶部）。
 */

/**
 * 创建 WebGL 上下文：浏览器用原生 WebGL（canvas.getContext），Node 用 headless-gl。
 * 两者同为 WebGL1 API，renderWebGL 对上下文来源无感知。
 * @returns {{gl: object, width: number, height: number, canvas?: HTMLCanvasElement}}
 */
export async function createGLContext(width, height) {
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const gl = canvas.getContext("webgl", { antialias: true, preserveDrawingBuffer: true, stencil: true });
    if (!gl) throw new Error("浏览器不支持 WebGL");
    return { gl, width, height, canvas };
  }
  // gl（headless-gl）已从依赖移除：Node 端不再内置原生 WebGL 实现。
  // 浏览器分支（上方）走原生 WebGL，不受影响。此处用 try/catch 捕获
  // MODULE_NOT_FOUND / 原生绑定缺失等异常，抛明确错误供上层判定（verify 据此 skip）。
  let createGL;
  try {
    createGL = (await import(/* node 原生包，浏览器打包时标记 external */ "gl")).default;
  } catch (e) {
    const err = new Error("Node 端 WebGL 后端不可用：未安装原生依赖 gl（browser-only）");
    err.code = "GL_UNAVAILABLE";
    err.cause = e;
    throw err;
  }
  let gl;
  try {
    gl = createGL(width, height, {
      antialias: true,
      preserveDrawingBuffer: true,
      stencil: true,
    });
  } catch (e) {
    const err = new Error("Node 端 WebGL 后端不可用：gl 上下文创建失败（browser-only）");
    err.code = "GL_UNAVAILABLE";
    err.cause = e;
    throw err;
  }
  return { gl, width, height };
}

const VS_SRC = `
attribute vec2 aPos;
attribute vec4 aCol;
varying vec4 vCol;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
  vCol = aCol;
}`;

const FS_SRC = `
precision mediump float;
varying vec4 vCol;
void main() {
  gl_FragColor = vCol;
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    gl.deleteShader(s); // 失败也要释放，否则反复失败会累积编译对象
    throw new Error(`shader 编译失败: ${log}`);
  }
  return s;
}

/** "#rrggbb" → [r, g, b]（0-1 浮点）。 */
function hexToRgbFloat(hex) {
  return [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
}

/** IR 坐标（y 向下）→ NDC。 */
function toNDC(x, y, width, height) {
  return [(x / width) * 2 - 1, 1 - (y / height) * 2];
}

/**
 * 耳切三角化（简单多边形，顶点数 < 100，足够本项目的花瓣/背景用）。
 * @returns {number[]} 扁平三角顶点序列 [x0,y0,x1,y1,...]
 */
export function triangulate(points) {
  const n = points.length;
  if (n < 3) return [];
  const idx = [...Array(n).keys()];
  // 保证逆时针（signed area > 0，注意本项目 y 轴向下，符号取反）
  let area2 = 0;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    area2 += a.x * b.y - b.x * a.y;
  }
  if (area2 < 0) idx.reverse();

  const tris = [];
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const pointInTri = (p, a, b, c) => {
    const d1 = cross(a, b, p);
    const d2 = cross(b, c, p);
    const d3 = cross(c, a, p);
    const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
    const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
    return !(hasNeg && hasPos);
  };
  let guard = 0;
  while (idx.length > 3 && guard++ < n * n) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const i0 = idx[(i + idx.length - 1) % idx.length];
      const i1 = idx[i];
      const i2 = idx[(i + 1) % idx.length];
      const a = points[i0];
      const b = points[i1];
      const c = points[i2];
      if (cross(a, b, c) <= 0) continue; // 凸性检查（逆时针要求 cross>0）
      let earOk = true;
      for (const j of idx) {
        if (j === i0 || j === i1 || j === i2) continue;
        if (pointInTri(points[j], a, b, c)) {
          earOk = false;
          break;
        }
      }
      if (!earOk) continue;
      tris.push(a, b, c);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break; // 数值退化，剩余点当扇处理
  }
  if (idx.length >= 3) {
    for (let i = 1; i < idx.length - 1; i++) {
      tris.push(points[idx[0]], points[idx[i]], points[idx[i + 1]]);
    }
  }
  return tris;
}

/**
 * path 的 segments 拉平为折线顶点序列。
 * Q（二次贝塞尔）按固定 qSegs 采样打平——确定性、且与真曲线的偏差
 * （花瓣尺度下 < 1px）远小于门禁容差。
 */
function pathToPolyline(segments, qSegs = 12) {
  const pts = [];
  let cur = null;
  for (const s of segments) {
    if (s.c === "M" || s.c === "L") {
      pts.push({ x: s.x, y: s.y });
      cur = s;
    } else if (s.c === "Q") {
      if (!cur) throw new Error("Q 段前必须有 M/L 定位起点");
      const p0 = cur;
      const p1 = { x: s.x, y: s.y };
      for (let i = 1; i <= qSegs; i++) {
        const t = i / qSegs;
        const mt = 1 - t;
        pts.push({
          x: mt * mt * p0.x + 2 * mt * t * s.cx + t * t * p1.x,
          y: mt * mt * p0.y + 2 * mt * t * s.cy + t * t * p1.y,
        });
      }
      cur = p1;
    } else {
      throw new Error(`WebGL 渲染器不支持的 segment: ${s.c}`);
    }
  }
  return pts;
}

/**
 * 把 stroke 折线转换为三角顶点（段四边形 + 关节圆扇）。
 * - 关节一律画圆扇（round join 近似，8 段）；
 * - linecap：butt 端点无扇；round 端点加扇；square 端点沿切向延伸半宽后平头；
 * - closed：闭合描边（path.closed 或 polygon 描边）补上末点→首点一段，
 *   且首尾都是关节而非端帽（与 Canvas/SVG 闭合路径语义一致）。
 */
function strokeToTris(pts, strokeWidth, linecap = "butt", closed = false) {
  const tris = [];
  const half = strokeWidth / 2;
  if (pts.length < 2) return tris;
  const addFan = (cx, cy, segs = 8) => {
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      tris.push({ x: cx, y: cy }, { x: cx + half * Math.cos(a0), y: cy + half * Math.sin(a0) }, { x: cx + half * Math.cos(a1), y: cy + half * Math.sin(a1) });
    }
  };
  // 闭合描边：补末点→首点一段（首尾变成关节）
  let work = closed && pts.length >= 3 ? [...pts, pts[0]] : pts;
  if (!closed && linecap === "square") {
    const ext = (p, q) => {
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const len = Math.hypot(dx, dy) || 1;
      return { x: p.x - (dx / len) * half, y: p.y - (dy / len) * half };
    };
    work = [ext(pts[0], pts[1]), ...pts, ext(pts[pts.length - 1], pts[pts.length - 2])];
  }
  for (let i = 0; i < work.length - 1; i++) {
    const p = work[i];
    const q = work[i + 1];
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) continue;
    const nx = (-dy / len) * half;
    const ny = (dx / len) * half;
    tris.push({ x: p.x + nx, y: p.y + ny }, { x: p.x - nx, y: p.y - ny }, { x: q.x - nx, y: q.y - ny });
    tris.push({ x: p.x + nx, y: p.y + ny }, { x: q.x - nx, y: q.y - ny }, { x: q.x + nx, y: q.y + ny });
  }
  // 关节圆（round join）+ 端点圆帽（仅 round cap）；闭合描边没有端点
  for (let i = 0; i < work.length; i++) {
    if (!closed && (i === 0 || i === work.length - 1) && linecap !== "round") continue;
    addFan(work[i].x, work[i].y);
  }
  return tris;
}

function circleToTris(cx, cy, r, segs = 64) {
  const tris = [];
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    tris.push({ x: cx, y: cy }, { x: cx + r * Math.cos(a0), y: cy + r * Math.sin(a0) }, { x: cx + r * Math.cos(a1), y: cy + r * Math.sin(a1) });
  }
  return tris;
}

/**
 * 渲染一份 IR 到 WebGL 上下文。
 * IR 坐标系尺寸由 render 给出；帧缓冲分辨率由 ctx 决定（两者解耦，
 * 这样可用 2× 分辨率上下文渲染同一份 IR 实现超采样）。
 * @param {Array} ir 与 svg/canvas 渲染器相同的指令序列
 * @param {{gl: object, width: number, height: number}} ctx createGLContext 的返回值
 * @param {{width: number, height: number}} render IR 逻辑尺寸（与 svg/canvas 同参）
 * @returns {Uint8Array} RGBA 像素（行 0 = 顶部，尺寸 = ctx.width × ctx.height）
 */
export function renderWebGL(ir, ctx, render = {}) {
  // 渲染器是公开 API：ctx/render 漏传时旧实现抛 destructure TypeError，错误看不出调用参数。
  if (!ctx || !ctx.gl) {
    throw new Error("renderWebGL: ctx 必须是 createGLContext 的返回值（含 gl）");
  }
  const { gl } = ctx;
  const { width: fbW, height: fbH } = ctx;
  // 渲染器是公开 API：render 传 null 时旧实现抛裸 destructure TypeError。
  if (!render || typeof render !== "object" || Array.isArray(render)) {
    throw new Error(`renderWebGL: render 必须是 {width,height} 对象，收到 ${JSON.stringify(render)}`);
  }
  const { width: irW, height: irH } = render;
  if (!Number.isFinite(irW) || !Number.isFinite(irH) || irW <= 0 || irH <= 0) {
    throw new Error(`renderWebGL: render.width/height 必须是正数，收到 ${JSON.stringify({ width: irW, height: irH })}`);
  }
  // 渲染器是公开 API：非数组 IR / 数组里混入 null 旧实现抛裸 TypeError，与 SVG/Canvas 同口径。
  if (!Array.isArray(ir)) {
    throw new Error(`renderWebGL: ir 必须是指令数组，收到 ${JSON.stringify(ir)}`);
  }

  // 资源在 try 外声明、finally 统一释放：链接失败/绘制抛错等异常路径也不能泄漏。
  let vs = null;
  let fs = null;
  let prog = null;
  let buf = null;
  try {
    vs = compile(gl, gl.VERTEX_SHADER, VS_SRC);
    fs = compile(gl, gl.FRAGMENT_SHADER, FS_SRC);
    prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(`program 链接失败: ${gl.getProgramInfoLog(prog)}`);
    }
    gl.useProgram(prog);
    buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const aPos = gl.getAttribLocation(prog, "aPos");
    const aCol = gl.getAttribLocation(prog, "aCol");
    gl.enableVertexAttribArray(aPos);
    gl.enableVertexAttribArray(aCol);
    gl.viewport(0, 0, fbW, fbH);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

    /** 上传三角顶点并绘制（color [r,g,b] 0-1，alpha 0-1）。 */
    const drawTris = (tris, color, alpha) => {
      const verts = new Float32Array(tris.length * 6);
      for (let i = 0; i < tris.length; i++) {
        const [nx, ny] = toNDC(tris[i].x, tris[i].y, irW, irH);
        verts[i * 6] = nx;
        verts[i * 6 + 1] = ny;
        verts[i * 6 + 2] = color[0];
        verts[i * 6 + 3] = color[1];
        verts[i * 6 + 4] = color[2];
        verts[i * 6 + 5] = alpha;
      }
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 24, 0);
      gl.vertexAttribPointer(aCol, 4, gl.FLOAT, false, 24, 8);
      gl.drawArrays(gl.TRIANGLES, 0, tris.length);
    };

    // 全屏四边形（IR 坐标，drawTris 内部统一走 toNDC），供模板掩码后单次 alpha 合成用
    const FULLSCREEN_QUAD = [
      { x: 0, y: 0 }, { x: irW, y: 0 }, { x: irW, y: irH },
      { x: 0, y: 0 }, { x: irW, y: irH }, { x: 0, y: irH },
    ];

    for (const inst of ir) {
      if (!inst || typeof inst !== "object") {
        throw new Error(`renderWebGL: 指令必须是对象，收到 ${JSON.stringify(inst)}`);
      }
      // 未知 op 必须与 SVG/Canvas 一样抛错：旧实现静默跳过，同一非法 IR 在 WebGL
      // 上渲染成空白、在另两个后端抛错，行为分叉且 G4 抓不到。
      if (inst.op !== "circle" && inst.op !== "polygon" && inst.op !== "path") {
        throw new Error(`WebGL 渲染器不支持的 op: ${inst.op}`);
      }
      const alpha = inst.opacity === undefined ? 1 : inst.opacity;

      // fill 与 stroke 是两条独立的涂色路径：IR 允许同一指令同时带两者
      // （ir/1：fill 与 stroke 至少其一，不是二选一），SVG/Canvas 都会各画一遍。
      // 旧实现按 "fill 优先" 二选一：stroke-only 的 polygon 被三角化成实心填充、
      // fill+stroke 的指令丢掉描边——与另两个渲染器分叉。现按语义分成两遍。
      if (inst.fill !== undefined) {
        const color = hexToRgbFloat(inst.fill);
        let fillTris = [];
        if (inst.op === "circle") fillTris = circleToTris(inst.cx, inst.cy, inst.r);
        else if (inst.op === "polygon") fillTris = triangulate(inst.points);
        else if (inst.op === "path") fillTris = triangulate(pathToPolyline(inst.segments));
        if (fillTris.length > 0) drawTris(fillTris, color, alpha);
      }

      if (inst.stroke !== undefined) {
        const color = hexToRgbFloat(inst.stroke);
        if (inst.op === "circle") {
          // 描边圆：环带三角互不重叠，直接混合即元素级语义
          const ring = ringToTris(inst.cx, inst.cy, inst.r, inst.stroke_width);
          if (ring.length > 0) drawTris(ring, color, alpha);
          continue;
        }
        const strokeTris =
          inst.op === "polygon"
            ? strokeToTris(inst.points, inst.stroke_width, "butt", true)
            : inst.op === "path"
              ? strokeToTris(pathToPolyline(inst.segments), inst.stroke_width, inst.linecap, inst.closed === true)
              : [];
        if (strokeTris.length === 0) continue;
        // 描边元素：三角化几何自重叠（关节扇叠四边形、弯折内侧重叠），
        // 直接混合会重复涂 alpha。两遍法：① 关颜色写覆盖掩码；② 全屏四边形单次合成。
        gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(gl.ALWAYS, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
        gl.colorMask(false, false, false, false);
        drawTris(strokeTris, color, 1.0);
        gl.colorMask(true, true, true, true);
        gl.stencilFunc(gl.EQUAL, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        drawTris(FULLSCREEN_QUAD, color, alpha);
        gl.disable(gl.STENCIL_TEST);
        gl.clear(gl.STENCIL_BUFFER_BIT);
      }
    }

    // 读回并垂直翻转（GL 行 0 = 底 → 图像行 0 = 顶）
    const raw = new Uint8Array(fbW * fbH * 4);
    gl.readPixels(0, 0, fbW, fbH, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    const out = new Uint8Array(fbW * fbH * 4);
    const rowBytes = fbW * 4;
    for (let y = 0; y < fbH; y++) {
      out.set(raw.subarray((fbH - 1 - y) * rowBytes, (fbH - y) * rowBytes), y * rowBytes);
      for (let x = 0; x < fbW; x++) out[y * rowBytes + x * 4 + 3] = 255;
    }
    return out;
  } finally {
    // 成功与异常路径都释放；未创建成功的项为 null（compile 内部会删掉自己失败的 shader）。
    if (buf) gl.deleteBuffer(buf);
    if (prog) gl.deleteProgram(prog);
    if (fs) gl.deleteShader(fs);
    if (vs) gl.deleteShader(vs);
  }
}

/**
 * 销毁 headless-gl 上下文（浏览器上下文无需销毁，安全返回 false）。
 * verify 等批量渲染场景每包一个上下文，不销毁会累积大量显存/内存。
 */
export function disposeGLContext(ctx) {
  const ext = ctx?.gl?.getExtension?.("STACKGL_destroy_context");
  if (ext && typeof ext.destroy === "function") {
    ext.destroy();
    return true;
  }
  return false;
}

/** 圆环描边 → 三角（外半径 r+w/2，内半径 r-w/2，各 64 段）。 */
function ringToTris(cx, cy, r, strokeWidth) {
  const ro = r + strokeWidth / 2;
  const ri = Math.max(0, r - strokeWidth / 2);
  const tris = [];
  const segs = 64;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const po0 = { x: cx + ro * Math.cos(a0), y: cy + ro * Math.sin(a0) };
    const po1 = { x: cx + ro * Math.cos(a1), y: cy + ro * Math.sin(a1) };
    const pi0 = { x: cx + ri * Math.cos(a0), y: cy + ri * Math.sin(a0) };
    const pi1 = { x: cx + ri * Math.cos(a1), y: cy + ri * Math.sin(a1) };
    tris.push(po0, po1, pi1);
    tris.push(po0, pi1, pi0);
  }
  return tris;
}

/**
 * 2× 超采样降采样：2W×2H 像素 → W×H（2×2 块平均）。
 * headless-gl 的 MSAA 不可靠，用"渲染 2 倍分辨率 + 块平均"软件模拟，
 * 效果等价于 MSAA×2——细描边画风的边缘噪声显著下降（M2 实测）。
 * @param {Uint8Array} pixels 2W×2H 的 RGBA
 * @param {number} width 目标宽
 * @param {number} height 目标高
 */
export function downsample2x(pixels, width, height) {
  const srcW = width * 2;
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const r00 = ((2 * y) * srcW + 2 * x) * 4;
      const r01 = ((2 * y) * srcW + 2 * x + 1) * 4;
      const r10 = ((2 * y + 1) * srcW + 2 * x) * 4;
      const r11 = ((2 * y + 1) * srcW + 2 * x + 1) * 4;
      for (let c = 0; c < 4; c++) {
        out[o + c] = Math.round((pixels[r00 + c] + pixels[r01 + c] + pixels[r10 + c] + pixels[r11 + c]) / 4);
      }
    }
  }
  return out;
}
