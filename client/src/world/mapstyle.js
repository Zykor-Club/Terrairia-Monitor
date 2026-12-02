// 低缩放整图配色：原版小地图（MapHelper）模型，1 格 = 1 px。
//
// 客户端流程（_analysis/decompiled/terraria1461n/Terraria/Map/MapHelper.cs）：
//   CreateMapTile(:1901) → GetTileType(:1926) / GetWallType(:1988) / GetBackgroundType(:2028)
//   → 得到 (type, option, paint) → colorLookup[tileLookup[type] + option]
//   → GetMapTileXnaColor(:1877)：MapColor 处理涂料（:1824），再乘 Light/255。
// 调色板由 tools/gen-map-colors.mjs 把 MapHelper.Initialize() 机械转译后导出（map-colors.js），
// 光照用我们自己的 light.js（LegacyLighting 移植）。
import {
  TILE_LOOKUP, WALL_LOOKUP, COLORS,
  LIQUID_POS, SKY_POS, DIRT_POS, ROCK_POS, HELL_POS,
  WALL_RANGE_START, WALL_RANGE_END,
} from './map-colors.js';
import { tileOption, wallOption, mapTilePaletteType } from './map-options.js';
import { PAINT_COLORS } from './paint.js';
import { createLighting } from './light.js';
import { F_ACTIVE, F_INACTIVE, F_LIQUID_SHIFT, F_SHIMMER, COAT_INVISIBLE_BLOCK, COAT_INVISIBLE_WALL } from './wld.js';

const STRIP = 128;            // 每次算这么多行光照，控制内存
const SKY_ROWS = 256;         // skyPosition 段长度（CalcSkyGradient）
const BIG_CELLS = 4_000_000;  // 超过这个格子数就用半分辨率光照（大世界）

// MapColor（MapHelper.cs:1824）：涂料对「单色地图点」的处理
// 29 暗影 = color * (min通道 * 0.3)；30 反色 = 255 - c（墙段再乘 0.5）；其余 = color * max通道
export function mapColor(r, g, b, paint, lookupIndex) {
  const pc = PAINT_COLORS[paint] || PAINT_COLORS[0];
  let hi = r / 255, mid = g / 255, lo = b / 255;
  if (mid > hi) { const t = hi; hi = mid; mid = t; }
  if (lo > hi) { const t = hi; hi = lo; lo = t; }
  // 取整放在这里：小地图的配色会被缓存成整数再乘光（mapstyle-dirty.js），
  // 若这里留小数，缓存一次 + 乘光一次会多舍入一次，与整图路径差 1/255。
  if (paint === 29) {
    const k = lo * 0.3;
    return [Math.round(pc[0] * k), Math.round(pc[1] * k), Math.round(pc[2] * k)];
  }
  if (paint === 30) {
    const isWall = lookupIndex >= WALL_RANGE_START && lookupIndex <= WALL_RANGE_END;
    const k = isWall ? 0.5 : 1;
    return [Math.round((255 - r) * k), Math.round((255 - g) * k), Math.round((255 - b) * k)];
  }
  return [Math.round(pc[0] * hi), Math.round(pc[1] * hi), Math.round(pc[2] * hi)];
}

// 天光渐变段的索引（CalcSkyGradient，MapHelper.cs:2079）
export function skyIndex(y, surface) {
  const k = Math.floor((SKY_ROWS - 1) * (y / Math.max(1, surface)));
  return SKY_POS + Math.max(0, Math.min(SKY_ROWS - 1, k));
}

// 半分辨率世界：给 light.js 用（大世界光照太贵，1/4 格子足够）
function shrink(world, s) {
  const W = world.w, H = world.h, T = world.tiles;
  const w2 = Math.ceil(W / s), h2 = Math.ceil(H / s);
  const n = w2 * h2;
  const flags = new Uint8Array(n), type = new Uint16Array(n), wall = new Uint16Array(n),
        liquid = new Uint8Array(n), coat = new Uint8Array(n);
  // 帧号/涂料也必须跟着「获胜的那一格」一起搬：light.js 的自发光按 frameX/frameY 分支
  // （篝火 215 只有 frameY<36 才亮，水蜡烛 519 要 frameY==90），缺了它们缩略世界一律按帧 0
  // 判成「点着」，小地图上熄灭的篝火/吊灯会凭空发光。
  const fr = world.frames || T.frames;
  const auxIn = T.aux;
  const aux = auxIn ? new Uint8Array(n) : null;
  const fx = fr ? new Int16Array(n) : null, fy = fr ? new Int16Array(n) : null;
  for (let y = 0; y < h2; y++) {
    for (let x = 0; x < w2; x++) {
      const di = x * h2 + y;
      let best = -1, bestFlags = 0, liq = 0, c = 0, wl = 0, bestSi = -1;
      for (let dy = 0; dy < s; dy++) {
        const sy = y * s + dy; if (sy >= H) break;
        for (let dx = 0; dx < s; dx++) {
          const sx = x * s + dx; if (sx >= W) break;
          const si = sx * H + sy;
          const f = T.flags[si];
          if ((f & F_ACTIVE) !== 0 && (f & F_INACTIVE) === 0) { best = T.type[si]; bestFlags = f; bestSi = si; }
          wl = Math.max(wl, T.wall[si]);
          liq = Math.max(liq, T.liquid[si]);
          if (T.coat) c |= T.coat[si];
        }
      }
      flags[di] = best >= 0 ? ((bestFlags | F_ACTIVE) & ~F_INACTIVE) : 0;
      type[di] = best >= 0 ? best : 0;
      wall[di] = wl; liquid[di] = liq; coat[di] = c;
      if (bestSi >= 0) {
        if (aux) aux[di] = auxIn[bestSi];
        if (fx) { fx[di] = fr.x[bestSi]; fy[di] = fr.y[bestSi]; }
      }
    }
  }
  // 地层参数按同样的比例缩下来：light.js 的 ambientAt 拿 y 和 worldSurface/underworldLayer 比，
  // 不搬就会把整个缩略世界当成「地表以上但无天光」或算错地狱带。
  return {
    w: w2, h: h2,
    // 注意：worldSurface/underworldLayer 故意不搬。缩略世界一旦有了「地表以上」，
    // ambientAt 的天光就会生效，而天光是沿格子竖向传播的 —— compute() 按 128 行分条带、
    // 条带间只带 MARGIN 余量，全量重画与脏矩形局部重画会出现 1px 级不一致
    // （tools/check-mapstyle-dirty.mjs 的「默认光照 paintAll」会失败）。
    // 小地图的天空/地狱配色本身由调色板决定（背景格天光固定 255，见上面 bgLight），
    // 不依赖光场，所以这里保持旧行为。
    tiles: aux ? { flags, type, wall, liquid, coat, aux } : { flags, type, wall, liquid, coat },
    ...(fx ? { frames: { x: fx, y: fy } } : {}),
  };
}

export function buildMapStyle(world, opts = {}) {
  const t0 = performance.now();
  const W = world.w, H = world.h, T = world.tiles;
  const ground = world.worldSurface || 0, rock = world.rockLayer || H - 192;
  const hell = H - 200;   // Main.UnderworldLayer（Main.cs:3001）

  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const img = g.createImageData(W, H);
  const px = img.data;

  const surface = new Int32Array(W);
  for (let x = 0; x < W; x++) {
    const base = x * H;
    let sy = -1;
    for (let y = 0; y < H; y++) {
      const i = base + y, f = T.flags[i];
      if ((f & F_ACTIVE) !== 0 && (f & F_INACTIVE) === 0) { sy = y; break; }
    }
    surface[x] = sy;
  }

  // 小地图是「地图」不是实况：给一个亮度下限，避免洞穴一片全黑（0 = 真实光照）
  const lf = Math.max(0, Math.min(0.9, opts.lightFloor ?? 0.3));
  const lfk = 1 - lf;
  const useLight = opts.light !== false;
  const s = useLight && W * H > BIG_CELLS ? 2 : 1;
  const lw = Math.ceil(W / s), lh = Math.ceil(H / s);
  const lworld = useLight ? (s === 1 ? world : shrink(world, s)) : null;
  const light = useLight ? createLighting(lworld) : null;
  const coatArr = T.coat;
  const fr = world.frames || T.frames;
  // 选色 option（MapHelper.GetTileBaseOption/GetWallBaseOption 的移植，见 map-options.js）：
  // 同一类型不同「状态」要用不同颜色（160 九色、178 七色、27 墙奇偶等），以前一律 option 0。
  const octx = { world, scene: null };
  let lightMs = 0;

  const STRIP_L = Math.max(8, Math.round(STRIP / s));
  for (let ly0 = 0; ly0 < lh; ly0 += STRIP_L) {
    const lsh = Math.min(STRIP_L, lh - ly0);
    let L = null;
    if (light) {
      const res = light.compute(0, ly0, lw, lsh);
      L = res.px; lightMs += res.ms;
    }
    const yStart = ly0 * s;
    const yEnd = Math.min(H, (ly0 + lsh) * s);

    for (let y = yStart; y < yEnd; y++) {
      const ly = ((y / s) | 0) - ly0;
      for (let x = 0; x < W; x++) {
        const i = x * H + y;
        const f = T.flags[i];
        const o = (y * W + x) * 4;
        const active = (f & F_ACTIVE) !== 0 && (f & F_INACTIVE) === 0;
        const liq = T.liquid[i];
        const wl = T.wall[i];
        const hiddenTile = coatArr ? (coatArr[i] & COAT_INVISIBLE_BLOCK) !== 0 : false;
        const hiddenWall = coatArr ? (coatArr[i] & COAT_INVISIBLE_WALL) !== 0 : false;

        let r = -1, gg = 0, b = 0;
        let bgLight = false;   // 背景格的天光固定 255（GetBackgroundType 里 newLight = 255）

        // 1) 方块（GetTileType）
        if (active && !hiddenTile) {
          const type = T.type[i];
          let skip = false;
          if ((type === 51 || type === 697) && ((x + y) & 1) === 0) skip = true;
          if (type === 19 && fr && fr.y[i] === 864) skip = true;
          if (!skip) {
            const fx = fr ? fr.x[i] : 0, fy = fr ? fr.y[i] : 0;
            const ptype = mapTilePaletteType(type, fx);
            const opt = tileOption(type, x, y, fx, fy, octx);
            const li = TILE_LOOKUP[ptype];
            const ci = (li + opt) * 4;
            r = COLORS[ci]; gg = COLORS[ci + 1]; b = COLORS[ci + 2];
            const paint = T.aux[i];
            if (paint > 0) {
              const c = mapColor(r, gg, b, paint, li);
              r = c[0]; gg = c[1]; b = c[2];
            }
          }
        }

        // 2) 液体 / 墙 / 背景（GetWallType：液体优先于墙）
        if (r < 0) {
          if (liq > 32) {
            const kind = (f & F_SHIMMER) ? 3 : Math.max(0, ((f >> F_LIQUID_SHIFT) & 3) - 1);
            const ci = (LIQUID_POS + kind) * 4;
            r = COLORS[ci]; gg = COLORS[ci + 1]; b = COLORS[ci + 2];
          } else if (wl > 0 && !hiddenWall) {
            const wli = WALL_LOOKUP[wl];
            const ci = (wli + wallOption(wl, x, y, 0)) * 4;
            r = COLORS[ci]; gg = COLORS[ci + 1]; b = COLORS[ci + 2];
            const paint = T.waux[i];
            if (paint > 0) {
              const c = mapColor(r, gg, b, paint, wli);
              r = c[0]; gg = c[1]; b = c[2];
            }
          } else if (y < ground) {
            const ci = skyIndex(y, ground) * 4;
            r = COLORS[ci]; gg = COLORS[ci + 1]; b = COLORS[ci + 2];
            bgLight = true;
          } else if (y >= hell) {
            const ci = HELL_POS * 4;
            r = COLORS[ci]; gg = COLORS[ci + 1]; b = COLORS[ci + 2];
          } else {
            const ci = ((y < rock ? DIRT_POS : ROCK_POS) + 0) * 4;
            r = COLORS[ci]; gg = COLORS[ci + 1]; b = COLORS[ci + 2];
          }
        }

        // 3) 乘光照（GetMapTileXnaColor 最后一步；这里加了下限 lf）
        if (bgLight || !L) {
          px[o] = r; px[o + 1] = gg; px[o + 2] = b; px[o + 3] = 255;
        } else {
          const lx = (x / s) | 0;
          const l = (ly * lw + lx) * 4;
          const lr = 255 * lf + L[l] * lfk, lg = 255 * lf + L[l + 1] * lfk, lb = 255 * lf + L[l + 2] * lfk;
          px[o] = Math.min(255, r * lr * 0.0039215686);
          px[o + 1] = Math.min(255, gg * lg * 0.0039215686);
          px[o + 2] = Math.min(255, b * lb * 0.0039215686);
          px[o + 3] = 255;
        }
      }
    }
  }

  g.putImageData(img, 0, 0);
  return { canvas: cv, surface, ms: performance.now() - t0, lightMs, lightScale: s };
}

// 兼容旧调用：TEdit 时代的 alpha 混合（mapstyle 之外没人用了，保留导出）
export function blend(ba, br, bg, bb, fa, fr, fg, fb) {
  const f = fa / 255, i = 1 - f;
  return [
    Math.round(f * fr + i * br),
    Math.round(f * fg + i * bg),
    Math.round(f * fb + i * bb),
    Math.round(f * fa + i * ba),
  ];
}