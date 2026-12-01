/**
 * 画廊/PWA 共用的展品清单：九算法，静态七算法 × 4 + 动画算法 × 4 + 骨架扁平插画 × 9。
 * build-gallery.mjs 与 build-pwa.mjs 共用，保证两个分发渠道作品一致。
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPackage } from "../src/package.js";

const SKELETON_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "examples", "skeletons");
const skeleton = (name) => JSON.parse(readFileSync(join(SKELETON_DIR, `${name}.json`), "utf8"));

export function curatedPackages() {
  const specs = [
    { algorithm: "radial-petals", seed: 42, params: { symmetry: 8, layers: 5, palette: "dorian" } },
    { algorithm: "radial-petals", seed: 2026, params: { symmetry: 12, layers: 3, palette: "nocturne" } },
    { algorithm: "radial-petals", seed: 7, params: { symmetry: 5, layers: 6, palette: "dorian" } },
    { algorithm: "radial-petals", seed: 9999, params: { symmetry: 16, layers: 2, palette: "rhapsody" } },
    { algorithm: "flow-field", seed: 42, params: { curves: 800, steps: 48, stepLen: 3, palette: "dorian" } },
    { algorithm: "flow-field", seed: 314, params: { curves: 1200, steps: 64, stepLen: 2.5, palette: "reverie" } },
    { algorithm: "flow-field", seed: 88, params: { curves: 500, steps: 32, stepLen: 4, palette: "dorian" } },
    { algorithm: "flow-field", seed: 2048, params: { curves: 300, steps: 96, stepLen: 2, palette: "nocturne" } },
    { algorithm: "packed-circles", seed: 42, params: { minR: 3, maxR: 20, attempts: 3000, palette: "nocturne" } },
    { algorithm: "packed-circles", seed: 2718, params: { minR: 4, maxR: 32, attempts: 2500, palette: "aubade" } },
    { algorithm: "packed-circles", seed: 1618, params: { minR: 2, maxR: 14, attempts: 4000, palette: "dorian" } },
    { algorithm: "packed-circles", seed: 7, params: { minR: 5, maxR: 40, attempts: 1500, palette: "nocturne" } },
    { algorithm: "mosaic-tiles", seed: 42, params: {} },
    { algorithm: "mosaic-tiles", seed: 777, params: { cols: 28, rows: 28, skipRate: 0.08, accentRate: 0.12, palette: "aubade" } },
    { algorithm: "mosaic-tiles", seed: 500, params: { cols: 12, rows: 12, skipRate: 0.2, palette: "nocturne" } },
    { algorithm: "mosaic-tiles", seed: 8888, params: { cols: 32, rows: 20, skipRate: 0.1, palette: "rhapsody" } },
    { algorithm: "wave-lines", seed: 42, params: {} },
    { algorithm: "wave-lines", seed: 2026, params: { rows: 40, waves: 5, amplitude: 22, thickness: 5, palette: "rhapsody" } },
    { algorithm: "wave-lines", seed: 314, params: { rows: 14, waves: 2, amplitude: 34, thickness: 6, palette: "dorian" } },
    { algorithm: "wave-lines", seed: 99, params: { rows: 28, waves: 4, amplitude: 12, thickness: 2, palette: "reverie" } },
    { algorithm: "voronoi-shards", seed: 42, params: {} },
    { algorithm: "voronoi-shards", seed: 555, params: { sites: 90, accentRate: 0.1, palette: "rhapsody" } },
    { algorithm: "voronoi-shards", seed: 314, params: { sites: 20, palette: "reverie" } },
    { algorithm: "voronoi-shards", seed: 618, params: { sites: 60, palette: "nocturne" } },
    { algorithm: "bezier-ribbons", seed: 42, params: {} },
    { algorithm: "bezier-ribbons", seed: 808, params: { ribbons: 60, curveRate: 0.8, accentRate: 0.15, palette: "aubade" } },
    { algorithm: "bezier-ribbons", seed: 271, params: { ribbons: 18, curveRate: 0.3, palette: "nocturne" } },
    { algorithm: "bezier-ribbons", seed: 1618, params: { ribbons: 36, curveRate: 0.55, palette: "rhapsody" } },
    // 动画示范（时序扩展首个作品）：轨道花瓣，4 秒循环
    { algorithm: "orbit-petals", seed: 42, params: {}, animation: { fps: 30, frames: 120 } },
    { algorithm: "orbit-petals", seed: 2026, params: { petals: 16, layers: 4, swirl: 2, breatheAmp: 0.1, palette: "nocturne" }, animation: { fps: 30, frames: 90 } },
    { algorithm: "orbit-petals", seed: 7, params: { petals: 6, layers: 2, swirl: 0, breatheAmp: 0.15, palette: "rhapsody" }, animation: { fps: 24, frames: 96 } },
    { algorithm: "orbit-petals", seed: 1618, params: { petals: 20, layers: 3, swirl: 3, palette: "reverie" }, animation: { fps: 30, frames: 150 } },
    // 骨架扁平插画（可验证文生图管线：语义层 → 骨架 → 指纹作品）：同骨架异 seed 换外衣
    { algorithm: "skeleton-flat", seed: 42, params: { skeleton: skeleton("cat"), palette: "dorian" } },
    { algorithm: "skeleton-flat", seed: 7, params: { skeleton: skeleton("cat"), palette: "nocturne" } },
    { algorithm: "skeleton-flat", seed: 314, params: { skeleton: skeleton("bot"), palette: "dorian" } },
    { algorithm: "skeleton-flat", seed: 42, params: { skeleton: skeleton("snowman"), palette: "dorian" } },
    { algorithm: "skeleton-flat", seed: 42, params: { skeleton: skeleton("rocket"), palette: "dorian" } },
    { algorithm: "skeleton-flat", seed: 42, params: { skeleton: skeleton("mushroom"), palette: "dorian" } },
    { algorithm: "skeleton-flat", seed: 42, params: { skeleton: skeleton("penguin"), palette: "dorian" } },
    { algorithm: "skeleton-flat", seed: 42, params: { skeleton: skeleton("rabbit"), palette: "dorian" } },
    { algorithm: "skeleton-flat", seed: 42, params: { skeleton: skeleton("christmas-tree"), palette: "aubade" } },
    { algorithm: "skeleton-flat", seed: 42, params: { skeleton: skeleton("tea"), palette: "dorian" } },
    { algorithm: "skeleton-flat", seed: 42, params: { skeleton: skeleton("house"), palette: "dorian" } },
    // P3b 多主体：skeleton-combo 左右并排（同画布多主体，各自独立选色）
    { algorithm: "skeleton-combo", seed: 42, params: { skeletons: [skeleton("cat"), skeleton("bot")], palette: "dorian", gap: 40 } },
    { algorithm: "skeleton-combo", seed: 2026, params: { skeletons: [skeleton("penguin"), skeleton("rabbit")], palette: "aubade", gap: 32 } },
    { algorithm: "skeleton-combo", seed: 7, params: { skeletons: [skeleton("snowman"), skeleton("rocket"), skeleton("tea")], palette: "rhapsody", gap: 24 } },
    { algorithm: "skeleton-combo", seed: 42, params: { skeletons: [skeleton("cat"), skeleton("bot")], palette: "nocturne", layout: "column", gap: 40 } },
  ];
  return specs.map((spec) => {
    const { animation, ...rest } = spec;
    return buildPackage({ ...rest, render: { target: "svg", width: 800, height: 800 }, animation });
  });
}
