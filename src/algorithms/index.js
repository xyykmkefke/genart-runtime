/**
 * 算法注册表：id → 算法模块。每个算法模块必须导出
 * { ALGORITHM: {id, version}, PARAMS_SCHEMA, validateParams, generate }。
 */
import * as radialPetals from "./radial-petals.js";
import * as flowField from "./flow-field.js";
import * as packedCircles from "./packed-circles.js";
import * as mosaicTiles from "./mosaic-tiles.js";
import * as waveLines from "./wave-lines.js";
import * as voronoiShards from "./voronoi-shards.js";
import * as bezierRibbons from "./bezier-ribbons.js";
import * as orbitPetals from "./orbit-petals.js";
import * as skeletonFlat from "./skeleton-flat.js";
import * as skeletonCombo from "./skeleton-combo.js";

export const ALGORITHMS = {
  [radialPetals.ALGORITHM.id]: radialPetals,
  [flowField.ALGORITHM.id]: flowField,
  [packedCircles.ALGORITHM.id]: packedCircles,
  [mosaicTiles.ALGORITHM.id]: mosaicTiles,
  [waveLines.ALGORITHM.id]: waveLines,
  [voronoiShards.ALGORITHM.id]: voronoiShards,
  [bezierRibbons.ALGORITHM.id]: bezierRibbons,
  [orbitPetals.ALGORITHM.id]: orbitPetals,
  [skeletonFlat.ALGORITHM.id]: skeletonFlat,
  [skeletonCombo.ALGORITHM.id]: skeletonCombo,
};

export const ALGORITHM_IDS = Object.keys(ALGORITHMS);

/** 取算法模块；未知 id 直接抛错（不静默回退）。 */
export function getAlgorithm(id) {
  const mod = ALGORITHMS[id];
  if (!mod) {
    throw new Error(`未知算法 "${id}"（可用: ${ALGORITHM_IDS.join(", ")}）`);
  }
  return mod;
}
