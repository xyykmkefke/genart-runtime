/**
 * 差异可视化：左=SVG(resvg) 中=Canvas(skia) 右=差异图（红=不一致采样点）。
 * 用法：node tools/visual-diff.mjs
 */
import { Resvg } from "@resvg/resvg-js";
import { createCanvas } from "@napi-rs/canvas";
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { mulberry32, range } from "../src/prng.js";
import { renderSVG } from "../src/renderers/svg.js";
import { renderCanvas } from "../src/renderers/canvas.js";
import { sampleCompare } from "../src/gates.js";

// 产物固定写仓库 examples/：不依赖 cwd（从 tools/ 或任意目录运行都不该 ENOENT/写错位置）
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const W = 400;
const H = 400;

function polylineIR({ n, opacity, strokeWidth, segmentsPerLine = 48 }) {
  const ir = [
    {
      op: "polygon",
      points: [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }],
      fill: "#101418",
    },
  ];
  const rng = mulberry32(42);
  for (let i = 0; i < n; i++) {
    let x = range(rng, 0, W);
    let y = range(rng, 0, H);
    const segments = [{ c: "M", x, y }];
    for (let s = 0; s < segmentsPerLine; s++) {
      const a = range(rng, 0, Math.PI * 2);
      x += 3 * Math.cos(a);
      y += 3 * Math.sin(a);
      segments.push({ c: "L", x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 });
    }
    ir.push({
      op: "path",
      segments,
      stroke: "#5aa9e6",
      stroke_width: strokeWidth,
      ...(opacity < 1 ? { opacity } : {}),
      closed: false,
    });
  }
  return ir;
}

const ir = polylineIR({ n: 20, opacity: 1, strokeWidth: 2 });
const svg = renderSVG(ir, { width: W, height: H });
const svgPix = new Resvg(svg, { fitTo: { mode: "width", value: W } }).render().pixels;
const canvas = createCanvas(W, H);
const ctx = canvas.getContext("2d");
renderCanvas(ir, ctx, { width: W, height: H });
const canvasPix = ctx.getImageData(0, 0, W, H).data;

// 拼三联图：左 SVG 中 Canvas 右 diff（放大 2 倍 = 1200x800）
const scale = 2;
const out = createCanvas(W * scale, H * scale);
const octx = out.getContext("2d");
octx.fillStyle = "#ffffff";
octx.fillRect(0, 0, W * scale, H * scale);
const putPix = (pix, dx) => {
  const img = octx.createImageData(W, H);
  img.data.set(pix);
  const tmp = createCanvas(W, H);
  tmp.getContext("2d").putImageData(img, 0, 0);
  octx.imageSmoothingEnabled = false;
  octx.drawImage(tmp, dx, 0, W * scale, H * scale);
};
putPix(svgPix, 0);
putPix(canvasPix, W * scale);

// diff：stride 1 逐像素，RGB 距离>24 标红
let mismatches = 0;
const diffCanvas = createCanvas(W, H);
const dctx = diffCanvas.getContext("2d");
const dimg = dctx.createImageData(W, H);
for (let i = 0; i < W * H; i++) {
  const j = i * 4;
  const dr = svgPix[j] - canvasPix[j];
  const dg = svgPix[j + 1] - canvasPix[j + 1];
  const db = svgPix[j + 2] - canvasPix[j + 2];
  const d = Math.sqrt(dr * dr + dg * dg + db * db);
  if (d > 24) {
    mismatches++;
    dimg.data[j] = 255;
    dimg.data[j + 1] = 0;
    dimg.data[j + 2] = 0;
    dimg.data[j + 3] = 255;
  } else {
    const v = Math.min(255, Math.round(d * 8));
    dimg.data[j] = v;
    dimg.data[j + 1] = v;
    dimg.data[j + 2] = v;
    dimg.data[j + 3] = 255;
  }
}
dctx.putImageData(dimg, 0, 0);
octx.drawImage(diffCanvas, W * scale * 2, 0, W * scale, H * scale);

const cmp = sampleCompare(svgPix, canvasPix, { width: W, height: H, stride: 4, maxDelta: 24 });
console.log(`stride4: ${cmp.mismatched}/${cmp.samples} = ${(cmp.rate * 100).toFixed(2)}%  逐像素不一致: ${mismatches}/${W * H}`);

writeFileSync(join(ROOT, "examples", "diagnose-triptych.png"), await out.encode("png"));
console.log("产物: examples/diagnose-triptych.png（左 SVG / 中 Canvas / 右 diff，红=不一致）");
