/** 探针：headless-gl 的模板缓冲支持情况。用法：node tools/probe-stencil.mjs */
const createGL = (await import("gl")).default;
const gl = createGL(64, 64, { antialias: true, preserveDrawingBuffer: true, stencil: true });
console.log("attributes:", JSON.stringify(gl.getContextAttributes()));
console.log("STENCIL_BITS:", gl.getParameter(gl.STENCIL_BITS));
console.log("DEPTH_BITS:", gl.getParameter(gl.DEPTH_BITS));

// 实测：写模板再读状态
gl.enable(gl.STENCIL_TEST);
gl.stencilFunc(gl.ALWAYS, 1, 0xff);
gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
gl.colorMask(false, false, false, false);
gl.beginPath?.();
console.log("stencil test enabled:", gl.isEnabled(gl.STENCIL_TEST));
