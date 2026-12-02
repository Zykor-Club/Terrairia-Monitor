// 方块/墙的贴图帧计算。
// 方块：忠实移植 Terraria 1.4.6.1 WorldGen.TileFrameCosmetic 的「通用 3×3 帧表」
//   （_analysis/decompiled/terraria1461n/Terraria/WorldGen.cs:85048-85410，共 16 种邻居组合 × 3 变体，
//    四邻全同时再按四个斜角细分）。importance 类型（tileFrameImportant）直接读 .wld 里存的帧。
//   .wld 只对 importance 类型存 frameX/frameY，普通方块由客户端重算 —— 这就是「暴露在空气中的方块
//   边缘应该独立」的来源。
import { F_ACTIVE } from './wld.js';
import { MERGE_DIRT, MERGE_BRICK, STONE_LIKE, MOSS, PILE, IMPORTANT } from './merge-sets.js';
import { MERGE_ALL } from './merge-rules.js';

const CELL = 18;    // 方块图集步长（16px 图形 + 2px 间隔）
const WALL = 36;    // 墙图集步长

export function isActive(world, x, y) {
  if (x < 0 || y < 0 || x >= world.w || y >= world.h) return false;
  return (world.tiles.flags[x * world.h + y] & F_ACTIVE) !== 0;
}

// 邻居类型：空格 / 越界 → -1。注意 TileID 0 是「泥土」，不能用 0 当「没有方块」的哨兵，
// 必须看 active 位（这个 bug 曾经让所有泥土都退化成纯色块、且邻格看不到泥土）。
function typeAt(world, x, y) {
  if (x < 0 || y < 0 || x >= world.w || y >= world.h) return -1;
  const i = x * world.h + y;
  if (!(world.tiles.flags[i] & F_ACTIVE)) return -1;
  return world.tiles.type[i];
}

// Main.tileStone：这些类型选帧时当成石头（1）
function norm(t) { return t > 0 && STONE_LIKE.has(t) ? 1 : t; }

// 变体号 num6（客户端 tile.frameNumber()，0..2；3 = 随机，用坐标散列稳定化）
function variant(world, i, x, y) {
  const v = world.tiles.fnum ? world.tiles.fnum[i] : 0;
  return v === 3 ? ((x * 7 + y * 13) % 3) : v;
}

// 邻居是否与自身「同族」（客户端 TileMergeAttempt + TileMergeAttemptWeird 的近似：
// importance 类型不参与合并；石头族归一为 1；泥土族/砖族/苔藓/沙堆各自可合并）
function merged(n, num) {
  if (n < 0) return false;
  if (n === num) return true;
  if (IMPORTANT.has(n) || IMPORTANT.has(num)) return false;
  if (STONE_LIKE.has(n)) n = 1;
  if (n === num) return true;
  // 客户端主规则：两边都是非平台实心块 → 当作同类缝合（这修掉了「异种实心块之间露出边框」的观感）
  if (MERGE_ALL.has(num) && MERGE_ALL.has(n)) return true;
  if (MERGE_DIRT.has(num) && MERGE_DIRT.has(n)) return true;
  if (MERGE_BRICK.has(num) && MERGE_BRICK.has(n)) return true;
  if (MOSS.has(num) && MOSS.has(n)) return true;
  if (PILE.has(num) && PILE.has(n)) return true;
  return false;
}

function pick(v, a, b, c) { return v === 0 ? a : (v === 1 ? b : c); }

/**
 * WorldGen.cs:85048-85410 的通用 3×3 帧表（返回值是图集像素坐标）。
 * u/d/l/r = 四邻同族；ul/ur/dl/dr = 四斜角同族。
 */
function genericFrame(u, d, l, r, ul, ur, dl, dr, v) {
  if (u && d && l && r) {
    // 四邻全同 → 看斜角决定内角/外角贴图
    if (!ul && !ur) return pick(v, [108, 18], [126, 18], [144, 18]);
    if (!dl && !dr) return pick(v, [108, 36], [126, 36], [144, 36]);
    if (!ul && !dl) return pick(v, [180, 0], [180, 18], [180, 36]);
    if (!ur && !dr) return pick(v, [198, 0], [198, 18], [198, 36]);
    return pick(v, [18, 18], [36, 18], [54, 18]);            // 全包围
  }
  if (!u && d && l && r) return pick(v, [18, 0], [36, 0], [54, 0]);        // 上暴露
  if (u && !d && l && r) return pick(v, [18, 36], [36, 36], [54, 36]);     // 下暴露
  if (u && d && !l && r) return pick(v, [0, 0], [0, 18], [0, 36]);         // 左暴露
  if (u && d && l && !r) return pick(v, [72, 0], [72, 18], [72, 36]);      // 右暴露
  if (!u && d && !l && r) return pick(v, [0, 54], [36, 54], [72, 54]);     // 左上外角
  if (!u && d && l && !r) return pick(v, [18, 54], [54, 54], [90, 54]);    // 右上外角
  if (u && !d && !l && r) return pick(v, [0, 72], [36, 72], [72, 72]);     // 左下外角
  if (u && !d && l && !r) return pick(v, [18, 72], [54, 72], [90, 72]);    // 右下外角
  if (u && d && !l && !r) return pick(v, [90, 0], [90, 18], [90, 36]);     // 左右都暴露
  if (!u && !d && l && r) return pick(v, [108, 72], [126, 72], [144, 72]); // 上下都暴露
  if (!u && d && !l && !r) return pick(v, [108, 0], [126, 0], [144, 0]);   // 只剩下面
  if (u && !d && !l && !r) return pick(v, [108, 54], [126, 54], [144, 54]); // 只剩上面
  if (!u && !d && !l && r) return pick(v, [162, 0], [162, 18], [162, 36]);  // 只剩右面
  if (!u && !d && l && !r) return pick(v, [216, 0], [216, 18], [216, 36]);  // 只剩左面
  return pick(v, [162, 54], [180, 54], [198, 54]);                          // 四邻全不同（孤立方块）
}

/**
 * 返回方块在贴图中的源位置（16×16）。
 * importance 类：直接用文件里存的帧；普通方块：走上面的 3×3 帧表。
 */
export function tileSource(world, x, y) {
  const i = x * world.h + y;
  const f = world.tiles.flags[i];
  if (!(f & F_ACTIVE)) return null;
  const t = world.tiles.type[i];
  if (world.frames && world.frames.stored[i]) {
    return { fx: world.frames.x[i], fy: world.frames.y[i], w: 16, h: 16 };
  }
  if (IMPORTANT.has(t) && !(world.frames && world.frames.stored[i])) {
    // importance 但文件里没帧（理论上不会发生）：按普通方块算，至少不出空洞
  }
  const me = norm(t);
  const v = variant(world, i, x, y);
  const u = merged(norm(typeAt(world, x, y - 1)), me);
  const d = merged(norm(typeAt(world, x, y + 1)), me);
  const l = merged(norm(typeAt(world, x - 1, y)), me);
  const r = merged(norm(typeAt(world, x + 1, y)), me);
  const ul = merged(norm(typeAt(world, x - 1, y - 1)), me);
  const ur = merged(norm(typeAt(world, x + 1, y - 1)), me);
  const dl = merged(norm(typeAt(world, x - 1, y + 1)), me);
  const dr = merged(norm(typeAt(world, x + 1, y + 1)), me);
  const [fx, fy] = genericFrame(u, d, l, r, ul, ur, dl, dr, v);
  return { fx, fy, w: 16, h: 16 };
}

/**
 * 墙的源矩形：墙图集 32×32 图元、36px 步长，绘制时取中间 16×16（客户端在 -8 偏移画 32×32）。
 */
export function wallSource(world, x, y) {
  const i = x * world.h + y;
  const wv = world.tiles.wall[i];
  if (!wv) return null;
  const same = (nx, ny) => (nx >= 0 && ny >= 0 && nx < world.w && ny < world.h) && world.tiles.wall[nx * world.h + ny] === wv;
  const upS = same(x, y - 1), downS = same(x, y + 1), leftS = same(x - 1, y), rightS = same(x + 1, y);
  let cx = leftS && rightS ? 1 : (leftS ? 2 : (rightS ? 0 : 1));
  let cy = upS && downS ? 1 : (upS ? 2 : (downS ? 0 : 1));
  return { fx: cx * WALL + 8, fy: cy * WALL + 8, w: 16, h: 16 };
}
