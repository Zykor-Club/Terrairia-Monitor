// 树木专用绘制：树冠（Tree_Tops_<style>）与树枝（Tree_Branches_<style>）。
// 客户端依据：Terraria/GameContent/Drawing/TileDrawing.cs:8211 DrawTrees()
//   frameX 22 = 树冠（xoffset 0）、44 = 左枝（xoffset +1）、66 = 右枝（xoffset -1），见 :8274/:8327/:8382
// 样式依据：Terraria/WorldGen.cs:63302 GetCommonTreeFoliageData（从树方块往下找地面类型，决定 treeStyle/宽高）
// 森林的四种树冠还取决于世界存档头里的 treeX[3] / treeStyle[4]（IO/WorldFile.cs:2077-2083）。
// 输入数据：world.treeX[3] / world.treeStyle[4]（存档头，WorldFile.cs:2077-2083）与
//           world.treeTops[13]（WorldGen.TreeTops 的 13 个区域变体，WorldFile.cs:2357 TreeTopsInfo.Load，
//           由 wld.js 的 readTreeTops() 按结构特征扫描得到，读不到时全 0 = 默认变体）。
//           注意：treeStyle[4] 是「森林四种风格的选择值」，treeTops 是「各区域树冠变体」，两者不能混用。
import { F_ACTIVE } from './wld.js';

// 会画树冠的方块类型（DrawTrees 里的 switch type: 5 / 583-589 / 596,616 / 634）
export const TREE_TYPES = new Set([5, 583, 584, 585, 586, 587, 588, 589, 596, 616, 634]);

// 空心树（神圣 3 / 19 / 20 号）的树冠是多帧大图：3 = 738×142（9 帧 ×82，帧高 140）、
// 19 = 1098×142（9 帧 ×122，宽 120）、20 = 1476×142（18 帧 ×82，treeFrame 再加 0/3/6/9/12/15）。
// 帧宽高由 foliageAt 直接给出，绘制时 sx = frame*(w+2) 对这三种图同样成立。
// 树冠帧号：frameY 220 → 1、242 → 2，其余 0（TileDrawing.cs:8226 getTreeFrame 等价物）。
export function getTreeFrame(frameY) {
  if (frameY === 220) return 1;
  if (frameY === 242) return 2;
  return 0;
}

// TreeTops 区域变体：areaId 见 GameContent/TreeTopsInfo.cs:7-38（Forest1..4=0..3、Corruption=4、Jungle=5、
// Snow=6、Hallow=7、Crimson=8、Desert=9、Ocean=10、GlowingMushroom=11、Underworld=12）。
export function treeTopsOf(world, areaId) {
  const t = world.treeTops;
  const v = t && areaId >= 0 && areaId < t.length ? t[areaId] : 0;
  return v || 0;
}

// 树冠样式与尺寸：移植 WorldGen.GetCommonTreeFoliageData（WorldGen.cs:63302-63457）。
//   xoffset 来自 frameX：44（左枝）+1、66（右枝）-1、其余 0（TileDrawing.cs:8274/8327/8382）。
//   返回 { style, w, h, frameAdd }：w/h 就是树冠帧的源矩形宽高（含 2px 间隔的规整值）。
export function foliageAt(world, x, y, xoffset) {
  if (x < 0 || x >= world.w || y < 0 || y >= world.h) return null;
  const { type, flags } = world.tiles;
  const self = type[x * world.h + y];
  // 往下走出同类方块，j 停在最后一格树干上，地面是它的下一格（对应 WorldGen.cs 里 i++ 之后取 type[i]）
  let j = y;
  while (j + 1 < world.h) {
    const i = x * world.h + (j + 1);
    if (!(flags[i] & F_ACTIVE) || type[i] !== self) break;
    j++;
  }
  const groundRow = Math.min(world.h - 1, j + 1);
  const ground = type[x * world.h + groundRow];
  const tops = world.treeTops || [];
  const tx = world.treeX || [0, 0, 0];
  switch (ground) {
    case 2: case 477: {
      const num = x + xoffset;
      // 三档 treeX：越大越靠右，取不同变体（WorldGen.cs:63307-63322）
      const v = num > tx[2] ? (tops[3] || 0) : num > tx[1] ? (tops[2] || 0) : num > tx[0] ? (tops[1] || 0) : (tops[0] || 0);
      const style = v === 0 ? 0 : v === 5 ? 10 : 5 + v;
      return { style, w: 80, h: 80, frameAdd: 0 };
    }
    case 23: case 661: return { style: 1, w: 80, h: 80, frameAdd: 0 };
    case 70: return { style: 14, w: 80, h: 80, frameAdd: 0 };
    case 199: case 662: return { style: 5, w: 80, h: 80, frameAdd: 0 };
    case 60: {
      // 丛林：地下用 13（116 宽），地面按 TreeTops[Jungle] 区分 2 / 11
      if (groundRow > world.worldSurface) return { style: 13, w: 116, h: 96, frameAdd: 0 };
      if ((tops[5] || 0) === 1) return { style: 11, w: 116, h: 96, frameAdd: 0 };
      return { style: 2, w: 114, h: 96, frameAdd: 0 };
    }
    case 147: {
      // 雪地：TreeTops[Snow]==0 走 12（每 10 列换 18），否则按列奇偶取 16/17
      // TODO: WorldGen.cs:63380-63410 还按左右半与奇偶细分 16/17，这里只做奇偶近似
      if ((tops[6] || 0) === 0) return { style: x % 10 === 0 ? 18 : 12, w: 80, h: 80, frameAdd: 0 };
      return { style: 16 + (x & 1), w: 80, h: 80, frameAdd: 0 };
    }
    case 109: case 492:
      // 神圣：空心树，9 帧 ×(80+2)，帧号还要加 (x%3)*3（WorldGen.cs:63411-63419）
      return { style: 3, w: 80, h: 140, frameAdd: (x % 3) * 3 };
    default: return null;
  }
}
// 收集一块区域内需要绘制的树冠/树枝（chunk 相对像素坐标）。
// 锚点可能在块外（树冠往上一百来像素），所以调用方要把扫描范围向外扩。
export function collectTreeDraws(world, x0, y0, w, h) {
  const { type, flags, aux } = world.tiles;
  const frames = world.frames || world.tiles.frames;
  const out = [];
  for (let x = x0 - 3; x < x0 + w + 3; x++) {
    if (x < 0 || x >= world.w) continue;
    for (let y = y0 - 6; y < y0 + h + 1; y++) {
      if (y < 0 || y >= world.h) continue;
      const i = x * world.h + y;
      if (!(flags[i] & F_ACTIVE)) continue;
      const t = type[i];
      if (!TREE_TYPES.has(t)) continue;
      const fx = frames.x[i], fy = frames.y[i];
      if (fy < 198 || fx < 22) continue;          // 只有 frameX>=22 且 frameY>=198 才进树冠逻辑
      const xoff = fx === 44 ? 1 : fx === 66 ? -1 : 0;
      const fol = foliageAt(world, x, y, xoff);
      if (!fol) continue;
      const frame = getTreeFrame(fy) + fol.frameAdd;
      const paint = aux ? aux[i] : 0;
      const px = (x - x0) * 16, py = (y - y0) * 16;
      const base = { style: fol.style, frame, paint };
      if (fx === 22) {
        // 树冠：锚点 (x*16+8, y*16+16)，原点 (w/2, h)，见 TileDrawing.cs:8300-8313
        out.push({ ...base, kind: 'top', w: fol.w, h: fol.h, ax: px + 8, ay: py + 16 });
      } else if (fx === 44) {
        // 左枝：锚点 (x*16+16, y*16+12)，原点 (40,24)，源矩形 (0, frame*42, 40, 40)
        out.push({ ...base, kind: 'branchL', w: 40, h: 40, ax: px + 16, ay: py + 12 });
      } else if (fx === 66) {
        // 右枝：锚点 (x*16, y*16+18)，原点 (0,30)，源矩形 (42, frame*42, 40, 40)
        out.push({ ...base, kind: 'branchR', w: 40, h: 40, ax: px, ay: py + 18 });
      }
    }
  }
  return out;
}

// 树干精灵是 20×20、按生物群系整块偏移（TileDrawing.cs:4696-4703）：
//   tileWidth = tileHeight = 20; tileFrameX += 176 * (treeBiome + 1);
// 绘制位置再左移 (20-16)/2 = 2（TileDrawing.cs:1017 num5）。
export function treeVariantAt(world, x, y) {
  const { type, flags } = world.tiles;
  if (x < 0 || x >= world.w || y < 0 || y >= world.h) return -1;
  const i = x * world.h + y;
  if (!(flags[i] & F_ACTIVE)) return -1;
  switch (type[i]) {
    case 23: case 661: return 0;
    case 60: return (y > world.worldSurface) ? 5 : 1;
    case 70: return 6;
    case 109: case 492: return 2;
    case 147: return 3;
    case 199: case 662: return 4;
    default: return -1;
  }
}

// 等价于 TileDrawing.GetTreeBiome（:1755-1796）：先按 frameX/frameY 把列号挪到树干列，
// 再往下走出同类方块，取地面的树种。
export function treeBiomeAt(world, tileX, tileY, frameX, frameY) {
  const { type, flags } = world.tiles;
  let x = tileX;
  if (frameX === 66 && frameY <= 45) x++;
  if (frameX === 88 && frameY >= 66 && frameY <= 110) x--;
  if (frameY >= 198) {
    if (frameX === 66) x--;
    else if (frameX === 44) x++;
  } else if (frameY >= 132) {
    if (frameX === 22) x--;
    else if (frameX === 44) x++;
  }
  if (x < 0 || x >= world.w) return -1;
  const self = type[tileX * world.h + tileY];
  let y = tileY;
  while (y < world.h) {
    const i = x * world.h + y;
    if (!(flags[i] & F_ACTIVE) || type[i] !== self) break;
    y++;
  }
  return treeVariantAt(world, x, y);
}