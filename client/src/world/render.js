// 世界位图构建：把解析后的 .wld 压成 1 格 = 1 px 的离屏画布。
// 颜色来自 tile-colors.js（由真实贴图采样），不是手调的。
import { tileRGB, wallRGB } from "./tile-colors.js";
import { F_ACTIVE, F_INACTIVE, F_LIQUID_SHIFT, F_SHIMMER } from "./wld.js";

const LIQUID_RGB = { 1: [47, 111, 208], 2: [216, 98, 42], 3: [200, 160, 58], 4: [192, 96, 208] };
const FALLBACK_RGB = [110, 100, 92];

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}

// 返回 { canvas, surface, stats }
export function buildWorldCanvas(world) {
  const { w, h, tiles } = world;
  const { type, wall, liquid, flags } = tiles;
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext("2d", { alpha: false });
  const img = ctx.createImageData(w, h);
  const px = img.data;

  // 每列第一个方块 = 该列地表，用来决定"天空 vs 地下"
  const surface = new Int32Array(w).fill(h);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) if (flags[x * h + y] & F_ACTIVE) { surface[x] = y; break; }
  }

  const t0 = performance.now();
  for (let x = 0; x < w; x++) {
    const surf = surface[x] || 1;
    for (let y = 0; y < h; y++) {
      const i = x * h + y;
      const f = flags[i];
      const o = (y * w + x) * 4;
      let r, g, b, has = false;

      if (f & F_ACTIVE) {
        const c = tileRGB(type[i]) || FALLBACK_RGB;
        const k = (f & F_INACTIVE) ? 0.55 : 1;
        r = c[0] * k; g = c[1] * k; b = c[2] * k; has = true;
      } else if (wall[i]) {
        const c = wallRGB(wall[i]);
        if (c) { r = c[0] * 0.62; g = c[1] * 0.62; b = c[2] * 0.62; has = true; }
      }

      if (!has) {
        if (y < surf) {
          const t = y / surf;              // 越高越暗，模拟大气
          r = 10 + 26 * t; g = 26 + 46 * t; b = 52 + 62 * t;
        } else {
          r = 8; g = 8; b = 11;            // 地下无墙：纯黑
        }
      }

      const liq = liquid[i];
      if (liq > 0) {
        const kind = (f & F_SHIMMER) ? 4 : (((f >> F_LIQUID_SHIFT) & 3) || 1);
        const lc = LIQUID_RGB[kind] || LIQUID_RGB[1];
        const a = Math.min(1, liq / 255) * 0.85;
        r = r * (1 - a) + lc[0] * a;
        g = g * (1 - a) + lc[1] * a;
        b = b * (1 - a) + lc[2] * a;
      }

      px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  return { canvas, surface, stats: { paintMs: Math.round(performance.now() - t0) } };
}
