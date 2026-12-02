// 只为贴图渲染推导样式，保留世界原始数据。
import { F_ACTIVE, F_HALF, F_INACTIVE, F_LIQUID_SHIFT, F_SHIMMER } from './wld.js';
import { MAIN } from './vanilla-sets.js';

const DIRT_GRASS = new Set([2, 23, 109, 199, 477, 492]);
const MUD_GRASS = new Set([60, 70, 661, 662]);
export const WATER_PLANTS = new Set([518, 519, 529, 530]);

export function tileAppearanceType(world, x, y, i) {
  const { type, flags, liquid } = world.tiles;
  const raw = type[i];
  const bare = DIRT_GRASS.has(raw) ? 0 : MUD_GRASS.has(raw) ? 59 : raw;
  if (world.live || bare === raw || !(flags[i] & F_ACTIVE)) return raw;
  // Liquid.cs:1540–1568 的 3×3 去草结果用于离线显示，实时服提供权威方块 ID。
  for (let gx = Math.max(0, x - 1); gx <= Math.min(world.w - 1, x + 1); gx++) {
    for (let gy = Math.max(0, y - 1); gy <= Math.min(world.h - 1, y + 1); gy++) {
      const k = gx * world.h + gy;
      if (liquid[k] && !(flags[k] & F_SHIMMER) && ((flags[k] >> F_LIQUID_SHIFT) & 3) === 2) return bare;
    }
  }
  return raw;
}

// TileDrawing.cs:687–692、8983–9013：从根向上找整株，走到穗尖就停止。
export function cattailSpan(world, x, y) {
  const { flags, type } = world.tiles;
  const frames = world.frames ?? world.tiles.frames;
  const col = x * world.h;
  const isCattail = (row) => (flags[col + row] & F_ACTIVE) && type[col + row] === 519;
  let root = y;
  while (root < world.h && isCattail(root) && frames.x[col + root] >= 90) root++;
  // 实时视口下方未加载时，先让调用方按已收到的单格绘制。
  if (root >= world.h || !isCattail(root) || root <= 10) return null;
  let top = root;
  while (top > 11 && frames.x[col + top] < 180 && isCattail(top - 1)) top--;
  if (top > y) return null;
  return { root, top };
}

export function plantDrawData(world, x, y, i, type) {
  const { flags, liquid, slope } = world.tiles;
  let top = 0, height = 16, flip = false;
  if (type === 518) {
    // TileDrawing.cs:4653–4679 / Main.DrawTileInWater:59130。
    let rise = (liquid[i] >> 4) - 3;
    const above = i - 1;
    if (y > 0 && (flags[above] & (F_ACTIVE | F_INACTIVE | F_HALF)) === F_ACTIVE
      && !slope?.[above] && MAIN.tileSolid[world.tiles.type[above]] && !MAIN.tileSolidTop[world.tiles.type[above]]) {
      rise = Math.min(rise, 8);
    }
    const below = i + 1;
    if (!liquid[i] && y + 1 < world.h && (flags[below] & (F_ACTIVE | F_INACTIVE)) === F_ACTIVE) {
      if (flags[below] & F_HALF) rise = -16 + Math.max(8, liquid[below] >> 4);
      else if (slope?.[below] === 1 || slope?.[below] === 2) rise -= 4;
    }
    top = -rise;
  } else if (type === 519) {
    // TileDrawing.cs:5309–5315：香蒲逐格的位置，不改变存档中的植株高度。
    top = 2; flip = (x & 1) === 0;
  } else if (type === 529) {
    // SeaOats 的帧样式由调用方传入，绘制高度见 TileDrawing.cs:4926–4931。
    top = -14; height = 32; flip = (x & 1) === 0;
  } else if (type === 530) {
    top = 2; // TileDrawing.cs:4779
  }
  return { top, height, flip };
}
