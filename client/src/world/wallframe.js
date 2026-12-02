// 墙选帧：WorldGen 的 Framing.WallFrame（_analysis/decompiled/terraria1461n/Terraria/Framing.cs:326-408）
// 与方块选帧不同，墙没有 .wld 存盘帧（WorldFile 完全不读写 wallFrameX/frameNumber），
// 载入世界时由 Framing.WallFrame 按 4 邻接 + 随机帧号现算。这里做同一件事，随机帧号用稳定哈希代替。
//
// 表来自 Framing.Initialize()：
//   :99-105  phlebasTileFrameNumberLookup（wallLargeFrames==1 的墙用）
//   :106-110 lazureTileFrameNumberLookup （wallLargeFrames==2 的墙用）
//   :111-116 centerWallFrameLookup        （四面都是墙时加一个偏移，落到 15..19 这 5 个「全填充」格）
//   :119-138 wallFrameLookup[20][4]       （4 邻接掩码 × 帧号 → 36px 格的整格坐标）
// 每项已经在 AddWallFrameLookup(:168-178) 里乘过 wallFrameSize=36。
import { F_ACTIVE, F_INACTIVE, COAT_INVISIBLE_WALL } from './wld.js';

const CELL = 36;   // 墙图集一格 36px（绘制时裁 32×32）

// [mask][frameNumber] → [cellX, cellY]
const WALL_FRAME_LOOKUP = [
  [[9, 3], [10, 3], [11, 3], [6, 6]],
  [[6, 3], [7, 3], [8, 3], [4, 6]],
  [[12, 0], [12, 1], [12, 2], [12, 5]],
  [[1, 4], [3, 4], [5, 4], [3, 6]],
  [[9, 0], [9, 1], [9, 2], [9, 5]],
  [[0, 4], [2, 4], [4, 4], [2, 6]],
  [[6, 4], [7, 4], [8, 4], [5, 6]],
  [[1, 2], [2, 2], [3, 2], [3, 5]],
  [[6, 0], [7, 0], [8, 0], [6, 5]],
  [[5, 0], [5, 1], [5, 2], [5, 5]],
  [[1, 3], [3, 3], [5, 3], [1, 6]],
  [[4, 0], [4, 1], [4, 2], [4, 5]],
  [[0, 3], [2, 3], [4, 3], [0, 6]],
  [[0, 0], [0, 1], [0, 2], [0, 5]],
  [[1, 0], [2, 0], [3, 0], [1, 5]],
  [[1, 1], [2, 1], [3, 1], [2, 5]],
  [[6, 1], [7, 1], [8, 1], [7, 5]],
  [[6, 2], [7, 2], [8, 2], [8, 5]],
  [[10, 0], [10, 1], [10, 2], [10, 5]],
  [[11, 0], [11, 1], [11, 2], [11, 5]],
];

const CENTER_WALL_FRAME = [[2, 0, 0], [0, 1, 4], [0, 3, 0]];
const PHLEBAS = [[2, 4, 2], [1, 3, 1], [2, 2, 4], [1, 1, 3]];
const LAZURE = [[1, 3], [2, 4]];

// Main.cs:10030-10218 里 wallLargeFrames 的非零项
const WALL_LARGE = {
  146: 1, 147: 1, 167: 1, 179: 1, 354: 1,
  185: 2, 224: 2, 274: 2, 323: 2, 324: 2, 325: 2, 326: 2, 327: 2, 328: 2, 329: 2, 330: 2,
  355: 2, 358: 2, 359: 2, 362: 2, 363: 2, 366: 2,
};

// TileID.Sets.TruncatesWalls（TileID.cs:365）：这些方块会「截断」墙的边框
const TRUNCATES_WALLS = new Set([54, 328, 459, 748]);

export function createWallFraming(world) {
  const W = world.w, H = world.h;
  const T = world.tiles;
  const coat = T.coat;

  // 邻居是否参与「墙的连边」：有墙，或者有截断墙的方块（Framing.cs:345-376）
  function counts(x, y, showEcho) {
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    const i = x * H + y;
    const hidden = coat ? (coat[i] & COAT_INVISIBLE_WALL) !== 0 : false;
    if (T.wall[i] > 0) return showEcho || !hidden;
    const f = T.flags[i];
    if ((f & F_ACTIVE) && !(f & F_INACTIVE) && TRUNCATES_WALLS.has(T.type[i])) return showEcho || !hidden;
    return false;
  }

  // 墙帧号（0..3）：大帧墙走固定表，其余用稳定哈希代替世界生成时的随机数
  function frameNumber(x, y, wallId) {
    const lf = WALL_LARGE[wallId] | 0;
    if (lf === 1) return PHLEBAS[y % 4][x % 3] - 1;
    if (lf === 2) return LAZURE[x % 2][y % 2] - 1;
    let hsh = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0;
    hsh = (hsh ^ (hsh >>> 13)) >>> 0;
    if (wallId === 21 && ((hsh >>> 5) & 1) === 0) return 2;
    return hsh % 3;
  }

  /** 返回该墙格在图集里的源坐标（像素），无墙返回 null。 */
  function source(x, y, showEcho) {
    const i = x * H + y;
    const wl = T.wall[i];
    if (!wl) return null;
    let num = 0;
    if (counts(x, y - 1, showEcho)) num |= 1;
    if (counts(x - 1, y, showEcho)) num |= 2;
    if (counts(x + 1, y, showEcho)) num |= 4;
    if (counts(x, y + 1, showEcho)) num |= 8;
    const fn = frameNumber(x, y, wl);
    if (num === 15) num += CENTER_WALL_FRAME[x % 3][y % 3];
    const row = WALL_FRAME_LOOKUP[num] || WALL_FRAME_LOOKUP[0];
    const pt = row[fn] || row[0];
    return { sx: pt[0] * CELL, sy: pt[1] * CELL };
  }

  return { source, frameNumber, counts };
}