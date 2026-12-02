// 整世界「小地图」渲染（原版 MapHelper 模型，1 格 = 1 px）。
// 与 client/src/world/mapstyle.js 同源：map-colors.js（MapHelper.Initialize 转译）+ light.js。
// 用法：node MapViewer/tools/render-minimap.mjs <world.wld> <out.png> [--nobg] [--nolight] [--scale=N]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseWorld, F_ACTIVE, F_INACTIVE, F_LIQUID_SHIFT, F_SHIMMER, COAT_INVISIBLE_BLOCK, COAT_INVISIBLE_WALL } from '../client/src/world/wld.js';
import {
  TILE_LOOKUP, WALL_LOOKUP, COLORS,
  LIQUID_POS, SKY_POS, DIRT_POS, ROCK_POS, HELL_POS,
  WALL_RANGE_START, WALL_RANGE_END,
} from '../client/src/world/map-colors.js';
import { PAINT_COLORS } from '../client/src/world/paint.js';
import { createLighting } from '../client/src/world/light.js';
import { encodePNG } from './xnb2png.cjs';

const args = process.argv.slice(2);
const worldPath = args[0], outPath = args[1];
if (!worldPath || !outPath) { console.error('用法: node render-minimap.mjs <world.wld> <out.png> [--nobg] [--nolight] [--scale=N]'); process.exit(1); }
const showBg = !args.includes('--nobg');
const useLight = !args.includes('--nolight');
const scaleArg = args.find((a) => a.startsWith('--scale='));
const SCALE = scaleArg ? Number(scaleArg.split('=')[1]) : 1;
const floorArg = args.find((a) => a.startsWith('--floor='));
const LIGHT_FLOOR = floorArg ? Math.max(0, Math.min(0.9, Number(floorArg.split('=')[1]))) : 0.3;

const SKY_ROWS = 256;
const STRIP = 128;

function mapColor(r, g, b, paint, lookupIndex) {
  const pc = PAINT_COLORS[paint] || PAINT_COLORS[0];
  let hi = r / 255, mid = g / 255, lo = b / 255;
  if (mid > hi) { const t = hi; hi = mid; mid = t; }
  if (lo > hi) { const t = hi; hi = lo; lo = t; }
  if (paint === 29) { const k = lo * 0.3; return [pc[0] * k, pc[1] * k, pc[2] * k]; }
  if (paint === 30) {
    const isWall = lookupIndex >= WALL_RANGE_START && lookupIndex <= WALL_RANGE_END;
    const k = isWall ? 0.5 : 1;
    return [(255 - r) * k, (255 - g) * k, (255 - b) * k];
  }
  return [pc[0] * hi, pc[1] * hi, pc[2] * hi];
}

function skyIndex(y, surface) {
  const k = Math.floor((SKY_ROWS - 1) * (y / Math.max(1, surface)));
  return SKY_POS + Math.max(0, Math.min(SKY_ROWS - 1, k));
}

const t0 = performance.now();
const world = parseWorld(fs.readFileSync(worldPath));
const tParse = performance.now() - t0;
const W = world.w, H = world.h, T = world.tiles;
const ground = world.worldSurface || 0, rock = world.rockLayer || H - 192, hell = H - 200;
const frames = world.frames || T.frames;

const out = Buffer.alloc(W * H * 4);
const light = useLight ? createLighting(world) : null;
let lightMs = 0;
const t1 = performance.now();

for (let y0 = 0; y0 < H; y0 += STRIP) {
  const sh = Math.min(STRIP, H - y0);
  let L = null;
  if (light) { const res = light.compute(0, y0, W, sh); L = res.px; lightMs += res.ms; }
  for (let y = y0; y < y0 + sh; y++) {
    for (let x = 0; x < W; x++) {
      const i = x * H + y;
      const f = T.flags[i];
      const active = (f & F_ACTIVE) !== 0 && (f & F_INACTIVE) === 0;
      const liq = T.liquid[i];
      const wl = T.wall[i];
      const coat = T.coat;
      const hiddenTile = coat ? (coat[i] & COAT_INVISIBLE_BLOCK) !== 0 : false;
      const hiddenWall = coat ? (coat[i] & COAT_INVISIBLE_WALL) !== 0 : false;
      let r = -1, g = 0, b = 0, bgLight = false;
      if (active && !hiddenTile) {
        const type = T.type[i];
        let skip = false;
        if ((type === 51 || type === 697) && ((x + y) & 1) === 0) skip = true;
        if (type === 19 && frames && frames.y[i] === 864) skip = true;
        if (!skip) {
          const ci = (TILE_LOOKUP[type] + 0) * 4;
          r = COLORS[ci]; g = COLORS[ci + 1]; b = COLORS[ci + 2];
          const paint = T.aux[i];
          if (paint > 0) { const c = mapColor(r, g, b, paint, TILE_LOOKUP[type]); r = c[0]; g = c[1]; b = c[2]; }
        }
      }
      if (r < 0) {
        if (liq > 32) {
          const kind = (f & F_SHIMMER) ? 3 : Math.max(0, ((f >> F_LIQUID_SHIFT) & 3) - 1);
          const ci = (LIQUID_POS + kind) * 4;
          r = COLORS[ci]; g = COLORS[ci + 1]; b = COLORS[ci + 2];
        } else if (wl > 0 && !hiddenWall) {
          const ci = (WALL_LOOKUP[wl] + 0) * 4;
          r = COLORS[ci]; g = COLORS[ci + 1]; b = COLORS[ci + 2];
          const paint = T.waux[i];
          if (paint > 0) { const c = mapColor(r, g, b, paint, WALL_LOOKUP[wl]); r = c[0]; g = c[1]; b = c[2]; }
        } else if (showBg) {
          if (y < ground) {
            const ci = skyIndex(y, ground) * 4;
            r = COLORS[ci]; g = COLORS[ci + 1]; b = COLORS[ci + 2]; bgLight = true;
          } else if (y >= hell) {
            const ci = HELL_POS * 4;
            r = COLORS[ci]; g = COLORS[ci + 1]; b = COLORS[ci + 2];
          } else {
            const ci = ((y < rock ? DIRT_POS : ROCK_POS) + 0) * 4;
            r = COLORS[ci]; g = COLORS[ci + 1]; b = COLORS[ci + 2];
          }
        } else {
          r = 0; g = 0; b = 0;
        }
      }
      let o = (y * W + x) * 4;
      if (L && !bgLight) {
        const l = ((y - y0) * W + x) * 4;
        const k = 1 - LIGHT_FLOOR, base = 255 * LIGHT_FLOOR;
        const lr = base + L[l] * k, lg = base + L[l + 1] * k, lb = base + L[l + 2] * k;
        out[o] = r * lr / 255; out[o + 1] = g * lg / 255; out[o + 2] = b * lb / 255;
      } else {
        out[o] = r; out[o + 1] = g; out[o + 2] = b;
      }
      out[o + 3] = 255;
    }
  }
}
const paintMs = performance.now() - t1;

let pngW = W, pngH = H, png = out;
if (SCALE !== 1) {
  pngW = Math.max(1, Math.round(W * SCALE)); pngH = Math.max(1, Math.round(H * SCALE));
  png = Buffer.alloc(pngW * pngH * 4);
  for (let y = 0; y < pngH; y++) {
    const sy = Math.min(H - 1, Math.floor(y / SCALE));
    for (let x = 0; x < pngW; x++) {
      const sx = Math.min(W - 1, Math.floor(x / SCALE));
      const si = (sy * W + sx) * 4, di = (y * pngW + x) * 4;
      png[di] = out[si]; png[di + 1] = out[si + 1]; png[di + 2] = out[si + 2]; png[di + 3] = 255;
    }
  }
}

fs.writeFileSync(outPath, encodePNG(pngW, pngH, png));
console.log(JSON.stringify({
  world: path.basename(worldPath), w: W, h: H, parseMs: Math.round(tParse), paintMs: Math.round(paintMs),
  lightMs: Math.round(lightMs), light: useLight, bytes: fs.statSync(outPath).size, out: outPath,
}));