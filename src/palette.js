/**
 * 命名调色板。颜色一律 "#rrggbb"。
 * 每个调色板 = 背景色 + 花瓣色数组 + 花心色数组。
 * M0 先内置两个；未来参数里的 "palette" 名在此注册。
 */
export const PALETTES = {
  dorian: {
    background: "#101418",
    petals: ["#5aa9e6", "#7fc8f8", "#f9f5f3", "#ffd166", "#ef476f", "#06d6a0"],
    hearts: ["#ffdfae", "#ffc4a3", "#e29578"],
  },
  nocturne: {
    background: "#0b0f2a",
    petals: ["#95d5b2", "#52b788", "#2d6a4f", "#a2d2ff", "#cdb4db", "#ffafcc"],
    hearts: ["#ffe5ec", "#ffc2d1", "#fb6f92"],
  },
  aubade: {
    // 晨曲：唯一浅背景调色板，配深色前景（G5 对比度按前景/背景双向成立）
    background: "#f4ede4",
    petals: ["#264653", "#2a5d4e", "#8a3b2f", "#b0661f", "#5b4a8a", "#31576b"],
    hearts: ["#e76f51", "#e9c46a", "#6b2f3a"],
  },
  rhapsody: {
    // 狂想曲：深紫底高饱和撞色
    background: "#12081f",
    petals: ["#ff4d6d", "#ff9e5e", "#ffd23f", "#3ddc97", "#4cc9f0", "#b388eb"],
    hearts: ["#fff3b0", "#ff8fa3", "#c1ffef"],
  },
  reverie: {
    // 幻想曲：低饱和雾感，明度仍保持 G5 可过（实测地板 ~5+）
    background: "#101418",
    petals: ["#8f9bb3", "#a8b8d8", "#c9ad9f", "#9db4a0", "#b59cc9", "#d0c2a8"],
    hearts: ["#e3d5c4", "#c9d8c5", "#d8c9e3"],
  },
};

/** 取调色板；未知名字直接抛错（不静默回退，符合"静默失败最贵"）。 */
export function getPalette(name) {
  const p = PALETTES[name];
  if (!p) {
    const known = Object.keys(PALETTES).join(", ");
    throw new Error(`未知调色板 "${name}"（可用: ${known}）`);
  }
  return p;
}

/** "#rrggbb" → [r, g, b] */
export function hexToRgb(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(hex);
  if (!m) throw new Error(`无法解析颜色 ${hex}`);
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

/** [r, g, b] → "#rrggbb" */
export function rgbToHex([r, g, b]) {
  // 非有限通道会经 Math.round→toString(16) 变成字面量 "NaN"，产出 "#NaN0000" 这类非法色；
  // 越界通道仍按原行为夹到 0–255。
  if (![r, g, b].every((v) => Number.isFinite(v))) {
    throw new Error(`rgbToHex: 通道必须是有限数，收到 ${JSON.stringify([r, g, b])}`);
  }
  const h = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

/** 两色线性插值（t ∈ [0,1]），返回 "#rrggbb"。 */
export function mixHex(a, b, t) {
  // 非有限 t 会让三个通道全变 NaN（产出 "#NaNNaNNaN"）；Infinity 之前会被静默夹到端点，
  // 同样不是文档语义。统一在入口报错。
  if (typeof t !== "number" || !Number.isFinite(t)) {
    throw new Error(`mixHex: t 必须是有限数，收到 ${JSON.stringify(t)}`);
  }
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex([r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t]);
}
