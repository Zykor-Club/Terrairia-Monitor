// Node 端预览渲染：把 .wld 的一段区域用真实贴图画成 PNG（用于快速验证渲染逻辑）
// 用法：node tools/preview-render.cjs <world.wld> <cx> <cy> <tilesW> <tilesH> <scale> <out.png> [wallMode]
//   wallMode: crop（默认，取 32x32 中心 16x16）| down（32x32 缩到 16x16）| none
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { parseWorld, F_ACTIVE } from '../client/src/world/wld.js';
import { tileSource, wallSource } from '../client/src/world/frames.js';
import { paintColor } from '../client/src/world/paint.js';
const require = createRequire(import.meta.url);
const { decode, encodePNG } = require('./xnb2png.cjs');

const IMG = 'D:/Steam/steamapps/common/Terraria/Content/Images';
const sheetCache = new Map();
function sheet(kind, id) {
  const key = kind + id;
  let s = sheetCache.get(key);
  if (!s) { try { s = decode(path.join(IMG, `${kind}_${id}.xnb`)); } catch { s = null; } sheetCache.set(key, s); }
  return s;
}
const tileSheet = (id) => sheet('Tiles', id);
const wallSheet = (id) => sheet('Wall', id);

function sample(tex, sx, sy) {
  if (!tex) return null;
  const x = Math.floor(sx), y = Math.floor(sy);
  if (x < 0 || y < 0 || x >= tex.w || y >= tex.h) return null;
  const i = (y * tex.w + x) * 4;
  const a = tex.rgba[i + 3];
  if (a === 0) return null;
  return [tex.rgba[i], tex.rgba[i + 1], tex.rgba[i + 2], a];
}
function blend(dst, di, src) {
  if (!src) return;
  const a = src[3] / 255;
  dst[di] = Math.round(src[0] * a + dst[di] * (1 - a));
  dst[di + 1] = Math.round(src[1] * a + dst[di + 1] * (1 - a));
  dst[di + 2] = Math.round(src[2] * a + dst[di + 2] * (1 - a));
  dst[di + 3] = 255;
}

const [worldPath, cxA, cyA, twA, thA, scA, outPath, wallModeA] = process.argv.slice(2);
const cx = +cxA, cy = +cyA, tw = +twA, th = +thA, sc = +scA;
const wallMode = wallModeA || 'crop';
const world = parseWorld(new Uint8Array(fs.readFileSync(worldPath)));
const outW = tw * sc, outH = th * sc;
const img = new Uint8Array(outW * outH * 4);

// 背景：每列地表以上天空渐变，以下纯黑
const surfaceCol = new Int32Array(world.w).fill(world.h);
for (let x = 0; x < world.w; x++) {
  for (let y = 0; y < world.h; y++) {
    if (world.tiles.flags[x * world.h + y] & F_ACTIVE) { surfaceCol[x] = y; break; }
  }
}
for (let py = 0; py < outH; py++) {
  const wy = cy + py / sc;
  for (let px = 0; px < outW; px++) {
    const i = (py * outW + px) * 4;
    const wx = Math.min(world.w - 1, Math.max(0, Math.floor(cx + px / sc)));
    const surface = surfaceCol[wx];
    if (wy < surface) {
      const t = Math.max(0, Math.min(1, wy / Math.max(1, surface)));
      img[i] = 10 + 26 * t; img[i + 1] = 26 + 46 * t; img[i + 2] = 52 + 62 * t; img[i + 3] = 255;
    } else { img[i] = 8; img[i + 1] = 8; img[i + 2] = 11; img[i + 3] = 255; }
  }
}

let drawnTiles = 0, drawnWalls = 0;
for (let ty = cy; ty < cy + th; ty++) {
  for (let tx = cx; tx < cx + tw; tx++) {
    if (tx < 0 || ty < 0 || tx >= world.w || ty >= world.h) continue;
    const i = tx * world.h + ty;
    const f = world.tiles.flags[i];
    const dx0 = Math.round((tx - cx) * sc), dy0 = Math.round((ty - cy) * sc);

    // 墙
    const wid = world.tiles.wall[i];
    if (wid && wallMode !== 'none') {
      const tex = wallSheet(wid);
      if (tex) {
        const fxi = world.tiles.wfx[i] * 36, fyi = world.tiles.wfy[i] * 36;
        const srcX = wallMode === 'crop' ? fxi + 8 : fxi;
        const srcY = wallMode === 'crop' ? fyi + 8 : fyi;
        const step = wallMode === 'crop' ? 1 : 2;
        const pc = paintColor(world.tiles.waux ? world.tiles.waux[i] : 0);
        for (let py = 0; py < sc; py++) for (let px = 0; px < sc; px++) {
          const c = sample(tex, srcX + Math.min(15, px * 16 / sc) * step, srcY + Math.min(15, py * 16 / sc) * step);
          if (c) blend(img, ((dy0 + py) * outW + (dx0 + px)) * 4, [c[0] * pc[0] / 255 * 0.62, c[1] * pc[1] / 255 * 0.62, c[2] * pc[2] / 255 * 0.62, 255]);
        }
        drawnWalls++;
      }
    }

    // 方块
    if (f & F_ACTIVE) {
      const t = world.tiles.type[i];
      const src = tileSource(world, tx, ty);
      const tex = tileSheet(t);
      if (src && tex) {
        for (let py = 0; py < sc; py++) for (let px = 0; px < sc; px++) {
          const c = sample(tex, src.fx + px * 16 / sc, src.fy + py * 16 / sc);
          if (c) {
            const dim = (f & 0x80) ? 0.55 : 1;
            const pc = paintColor(world.tiles.aux[i]);
            blend(img, ((dy0 + py) * outW + (dx0 + px)) * 4, [c[0] * pc[0] / 255 * dim, c[1] * pc[1] / 255 * dim, c[2] * pc[2] / 255 * dim, c[3]]);
          }
        }
        drawnTiles++;
      }
    }

    // 液体
    const liq = world.tiles.liquid[i];
    if (liq > 32) {
      const kind = (world.tiles.flags[i] >> 4) & 3;
      const col = kind === 2 ? [40, 180, 40] : kind === 1 ? [220, 110, 40] : [40, 90, 200];
      const a = Math.min(0.85, liq / 255 * 1.6);
      for (let py = 0; py < sc; py++) for (let px = 0; px < sc; px++)
        blend(img, ((dy0 + py) * outW + (dx0 + px)) * 4, [col[0], col[1], col[2], a * 255]);
    }
  }
}

fs.writeFileSync(outPath, encodePNG(outW, outH, Buffer.from(img.buffer)));
console.log(`wrote ${outPath} ${outW}x${outH} tiles=${drawnTiles} walls=${drawnWalls}`);