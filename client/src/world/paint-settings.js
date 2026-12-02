// 特判组（草地/树/棕榈）油漆设置表：Terraria TreePaintSystemData.cs 的 1:1 移植。
//
// 为什么要这张表：普通漆是「通道槽位重排」（见 paint-shader.js）；而草地、树冠这类贴图
// 上漆时客户端走的是另一套 pass（shader index 28-39 = Pass29-40），它先把像素转成 HSV，
// 只有【色相 + 饱和度】落进该类型的窗口才上色，否则原样保留——这就是「红漆刷草地只把草叶
// 染红、泥巴不变」的原因。窗口参数由 C# 侧每帧 SetValue 进 c0..c5（LeafMinHue/LeafMaxHue/
// LeafMinSat/LeafMaxSat/LeafHueTestOffset/InvertSpecialGroupResult），表值来源：
//   _analysis/decompiled/terraria1461n/Terraria/GameContent/TreePaintSystemData.cs:16-397
// 分发判据：Main.ConvertPaintIdToTileShaderIndex（Main.cs:60296-60315）——
//   只有 paint 1..12 且该类型 UseSpecialGroups=true 才进特判组；13-24 深层 / 25-30 一律普通组。

const f = Math.fround;

// TreePaintingSettings 的默认值：C# 数值字段 0、bool false → 「表里没写就是 0」
function leaf(hueMin, hueMax, satMin, satMax, invert = false, off = 0) {
  return {
    useSpecialGroups: true, useWallShaderHacks: false,
    hueTestOffset: f(off), minHue: f(hueMin), maxHue: f(hueMax),
    minSat: f(satMin), maxSat: f(satMax), invert,
  };
}

// TreePaintSystemData.cs:16-245 —— 24 项具名设置
export const SPECIAL_PAINT_SETTINGS = {
  DefaultDirt: leaf(0.03, 0.08, 0.38, 0.53, true),                 // :16-24 泥面默认（反相：把土染走、叶子留着）
  CullMud: leaf(0.42, 0.55, 0.2, 0.27, true, 0.5),                 // :26-35 泥/丛林草
  WoodPurity: leaf(1 / 6, 5 / 6, 0, 1),                            // :37-44 森林
  WoodCorruption: leaf(0.5, 1, 0.27, 1),                           // :46-53 腐化
  WoodJungle: leaf(1 / 6, 5 / 6, 0, 1),                            // :55-62 丛林
  WoodHallow: leaf(0, 1, 0, 0.34, true),                           // :64-72 神圣
  WoodSnow: leaf(0, 5 / 72, 0, 1),                                 // :74-81 雪地
  WoodCrimson: leaf(1 / 3, 2 / 3, 0, 1, true),                     // :83-91 猩红
  WoodJungleUnderground: leaf(1 / 6, 5 / 6, 0, 1),                 // :93-100 地下丛林
  WoodGlowingMushroom: leaf(0.5, 5 / 6, 0, 1),                     // :102-109 发光蘑菇
  VanityCherry: leaf(5 / 6, 1, 0, 1),                              // :111-118 樱花
  VanityYellowWillow: leaf(0, 0.025, 0, 1, true),                  // :120-128 黄柳
  TreeAsh: leaf(0, 0.025, 0, 1, true),                             // :130-138 灰烬
  GemTreeRuby: leaf(0, 1, 0, 0.0027777778, true),                  // :140-148 宝石树（按饱和度卡，几乎整棵都上色）
  GemTreeAmber: leaf(0, 1, 0, 0.0027777778, true),                 // :150-158
  GemTreeSapphire: leaf(0, 1, 0, 0.0027777778, true),              // :160-168
  GemTreeEmerald: leaf(0, 1, 0, 0.0027777778, true),               // :170-178
  GemTreeAmethyst: leaf(0, 1, 0, 0.0027777778, true),              // :180-188
  GemTreeTopaz: leaf(0, 1, 0, 0.0027777778, true),                 // :190-198
  GemTreeDiamond: leaf(0, 1, 0, 0.0027777778, true),               // :200-208
  PalmTreePurity: leaf(11 / 72, 0.25, 0.88, 1),                    // :210-217 棕榈
  PalmTreeCorruption: leaf(0, 1, 0.4, 1),                          // :219-226
  PalmTreeCrimson: leaf(1 / 3, 19 / 36, 0, 1, false, 0.5),         // :228-236
  PalmTreeHallow: leaf(0.5, 11 / 18, 0, 1),                        // :238-245
};

// GetWallSettings（:399-402）恒为「无特判组 + 墙 shader hack」：墙永远走普通槽位式，
// 只有 paint 30 的墙档不同（Pass44）。这里只留形状，供 isWall 判断。
export const WALL_PAINT_SETTINGS = {
  useSpecialGroups: false, useWallShaderHacks: true,
  hueTestOffset: 0, minHue: 0, maxHue: 0, minSat: 0, maxSat: 0, invert: false,
};

// GetTileSettings（:252-324）——1:1 分支顺序。返回 null = DefaultNoSpecialGroups（走普通组）。
// tileStyle 只有 type 5（树干）/323（棕榈树干）会用到；其余类型传 0。
export function getTilePaintSettings(tileType, tileStyle = 0) {
  switch (tileType) {
    case 0: case 2: case 23: case 109: case 199: case 477: case 492: case 633:
      return SPECIAL_PAINT_SETTINGS.DefaultDirt;                    // :258-266 泥面八型
    case 59: case 60: case 70:
      return SPECIAL_PAINT_SETTINGS.CullMud;                        // :267-269
    case 5:
      // 树干：样式 0..6 = 腐化/丛林/神圣/雪地/猩红/地下丛林/发光蘑菇，其余（含 -1）= 森林
      switch (tileStyle) {
        case 0: return SPECIAL_PAINT_SETTINGS.WoodCorruption;       // :274
        case 1: return SPECIAL_PAINT_SETTINGS.WoodJungle;           // :275
        case 2: return SPECIAL_PAINT_SETTINGS.WoodHallow;           // :276
        case 3: return SPECIAL_PAINT_SETTINGS.WoodSnow;             // :277
        case 4: return SPECIAL_PAINT_SETTINGS.WoodCrimson;          // :278
        case 5: return SPECIAL_PAINT_SETTINGS.WoodJungleUnderground; // :279
        case 6: return SPECIAL_PAINT_SETTINGS.WoodGlowingMushroom;  // :280
        default: return SPECIAL_PAINT_SETTINGS.WoodPurity;          // :281
      }
    case 323:
      switch (tileStyle) {
        case 0: case 4: return SPECIAL_PAINT_SETTINGS.PalmTreePurity;    // :288-290
        case 1: case 5: return SPECIAL_PAINT_SETTINGS.PalmTreeCrimson;   // :291-293
        case 2: case 6: return SPECIAL_PAINT_SETTINGS.PalmTreeHallow;    // :294-296
        case 3: case 7: return SPECIAL_PAINT_SETTINGS.PalmTreeCorruption; // :297-299
        default: return SPECIAL_PAINT_SETTINGS.WoodPurity;               // :286-287
      }
    case 587: return SPECIAL_PAINT_SETTINGS.GemTreeRuby;       // :301-302
    case 588: return SPECIAL_PAINT_SETTINGS.GemTreeDiamond;    // :303-304
    case 584: return SPECIAL_PAINT_SETTINGS.GemTreeAmethyst;   // :305-306
    case 583: return SPECIAL_PAINT_SETTINGS.GemTreeTopaz;      // :307-308
    case 585: return SPECIAL_PAINT_SETTINGS.GemTreeSapphire;   // :309-310
    case 586: return SPECIAL_PAINT_SETTINGS.GemTreeEmerald;    // :311-312
    case 589: return SPECIAL_PAINT_SETTINGS.GemTreeAmber;      // :313-314
    case 595: case 596: return SPECIAL_PAINT_SETTINGS.VanityCherry;       // :315-317
    case 615: case 616: return SPECIAL_PAINT_SETTINGS.VanityYellowWillow; // :318-320
    case 634: return SPECIAL_PAINT_SETTINGS.TreeAsh;                      // :321-322
    default: return null;                                     // :256-257
  }
}

// GetTreeFoliageSettings（:326-397）——树冠/树枝贴图（Tree_Tops_/Tree_Branches_）专用。
// 注意 default 分支是 DefaultDirt（:330-331），不是普通组。foliageStyle 只有 15/21（棕榈）用。
export function getTreeFoliageSettings(foliageIndex, foliageStyle = 0) {
  const palm = (style) => {
    switch (style) {
      case 0: case 4: return SPECIAL_PAINT_SETTINGS.PalmTreePurity;    // :347-348
      case 1: case 5: return SPECIAL_PAINT_SETTINGS.PalmTreeCrimson;   // :349-350
      case 2: case 6: return SPECIAL_PAINT_SETTINGS.PalmTreeHallow;    // :351-352
      case 3: case 7: return SPECIAL_PAINT_SETTINGS.PalmTreeCorruption; // :353-354
      default: return SPECIAL_PAINT_SETTINGS.WoodPurity;               // :345-346
    }
  };
  switch (foliageIndex) {
    case 0: case 6: case 7: case 8: case 9: case 10:
      return SPECIAL_PAINT_SETTINGS.WoodPurity;             // :333-338
    case 15: case 21: return palm(foliageStyle);            // :339-357
    case 2: case 11: case 13:
      return SPECIAL_PAINT_SETTINGS.WoodJungle;             // :358-361
    case 1: return SPECIAL_PAINT_SETTINGS.WoodCorruption;   // :362-363
    case 3: case 19: case 20:
      return SPECIAL_PAINT_SETTINGS.WoodHallow;             // :364-367
    case 4: case 12: case 16: case 17: case 18:
      return SPECIAL_PAINT_SETTINGS.WoodSnow;               // :368-373
    case 5: return SPECIAL_PAINT_SETTINGS.WoodCrimson;      // :374-375
    case 14: return SPECIAL_PAINT_SETTINGS.WoodGlowingMushroom; // :376-377
    case 22: return SPECIAL_PAINT_SETTINGS.GemTreeTopaz;    // :378-379
    case 23: return SPECIAL_PAINT_SETTINGS.GemTreeAmethyst; // :380-381
    case 24: return SPECIAL_PAINT_SETTINGS.GemTreeSapphire; // :382-383
    case 25: return SPECIAL_PAINT_SETTINGS.GemTreeEmerald;  // :384-385
    case 26: return SPECIAL_PAINT_SETTINGS.GemTreeRuby;     // :386-387
    case 27: return SPECIAL_PAINT_SETTINGS.GemTreeDiamond;  // :388-389
    case 28: return SPECIAL_PAINT_SETTINGS.GemTreeAmber;    // :390-391
    case 29: return SPECIAL_PAINT_SETTINGS.VanityCherry;    // :392-393
    case 30: return SPECIAL_PAINT_SETTINGS.VanityYellowWillow; // :394-395
    default: return SPECIAL_PAINT_SETTINGS.DefaultDirt;     // :330-331
  }
}

// 某个方块类型上漆时该用哪套设置（UseSpecialGroups=false / 不在表里 → null = 普通组）
export function tileSpecialSettings(tileType, tileStyle = 0) {
  const s = getTilePaintSettings(tileType, tileStyle);
  return s && s.useSpecialGroups ? s : null;
}
