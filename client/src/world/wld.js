// .wld 解析器（Terraria 1.4.6.1 / 世界文件版本 279 及以下）
// 纯 ESM，浏览器与 Node 通用。
// 参考：_analysis\decompiled\terraria1461n\Terraria\IO\WorldFile.cs
//   LoadFileFormatHeader :1928  LoadHeader :1978  LoadWorldTiles :2547

const MAGIC = 27981915666277746n; // 0x6369676F6C6572

class Reader {
  constructor(bytes) {
    this.u8 = bytes;
    this.dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.p = 0;
  }
  seek(p) { this.p = p; }
  byte() { return this.u8[this.p++]; }
  u16() { const v = this.dv.getUint16(this.p, true); this.p += 2; return v; }
  i16() { const v = this.dv.getInt16(this.p, true); this.p += 2; return v; }
  i32() { const v = this.dv.getInt32(this.p, true); this.p += 4; return v; }
  u32() { const v = this.dv.getUint32(this.p, true); this.p += 4; return v; }
  u64() { const v = this.dv.getBigUint64(this.p, true); this.p += 8; return v; }
  f64() { const v = this.dv.getFloat64(this.p, true); this.p += 8; return v; }
  bytes(n) { const s = this.u8.subarray(this.p, this.p + n); this.p += n; return s; }
  // BinaryReader.ReadString：7bit 变长长度 + UTF-8
  str() {
    let len = 0, shift = 0, b;
    do { b = this.u8[this.p++]; len |= (b & 0x7f) << shift; shift += 7; } while (b & 0x80);
    const sub = this.u8.subarray(this.p, this.p + len);
    this.p += len;
    return new TextDecoder("utf-8").decode(sub);
  }
}

// TreeTops 的 13 个区域变体（WorldGen.TreeTops.Save → TreeTopsInfo.Save：int count=13 + 13 个 int）。
// 头部里它夹在「灯笼夜 4 字节」和「强制万圣节/圣诞节 2 字节」之间（WorldFile.cs:2352-2360），
// 前面有若干变长字段，位置不固定 —— 所以用结构特征扫描：count==13、13 个值都在 0..40、
// 紧随其后是 2 个 bool、4 个矿脉 id（int32）、再 7 个 bool。
function readTreeTops(dv, start, end) {
  for (let o = start; o + 82 <= end; o++) {
    if (dv.getInt32(o, true) !== 13) continue;
    let ok = true;
    for (let k = 0; k < 13; k++) {
      const v = dv.getInt32(o + 4 + k * 4, true);
      if (!(v >= 0 && v <= 120)) { ok = false; break; }   // 各区域取值域不同，雪地会到 52，放宽到 120
    }
    if (!ok) continue;
    let b = o + 4 + 52;
    for (let k = 0; k < 2; k++) if (dv.getUint8(b + k) > 1) ok = false;   // forceHalloween / forceXMas
    const ore = o + 58;   // 2 个 bool 之后是 4 个矿脉 id（WorldFile.cs:2368-2374）
    for (let k = 0; k < 4; k++) {
      const v = dv.getInt32(ore + k * 4, true);
      if (!(v >= 0 && v < 800)) ok = false;
    }
    const bools = ore + 16;
    for (let k = 0; k < 7; k++) if (dv.getUint8(bools + k) > 1) ok = false;
    if (!ok) continue;
    const out = new Int32Array(13);
    for (let k = 0; k < 13; k++) out[k] = dv.getInt32(o + 4 + k * 4, true);
    return out;
  }
  return new Int32Array(13);
}

// flags 位定义
export const F_ACTIVE = 1;      // 有方块
export const F_HALF = 2;        // 半砖
export const F_SLOPE_SHIFT = 2; // bit2-3：斜坡 1..3（1=左上 2=右上 3=右下? 见 Tile.Slope）
export const F_LIQUID_SHIFT = 4;// bit4-5：1 水 / 2 岩浆 / 3 蜂蜜
export const F_SHIMMER = 0x40;  // 微光
export const F_INACTIVE = 0x80; // 制动器关闭（半透明）

export const LIQUID_NONE = 0;

// 涂层（.wld 的第 4 个子字节 b4，WorldFile.cs:1565-1580 / Tile.cs:528-577、:718-733）
// 位值与原版一致：2 回声方块(invisibleBlock) / 4 回声墙(invisibleWall) /
// 8 发光方块(fullbrightBlock) / 16 发光墙(fullbrightWall)
export const COAT_INVISIBLE_BLOCK = 2;
export const COAT_INVISIBLE_WALL = 4;
export const COAT_FULLBRIGHT_BLOCK = 8;
export const COAT_FULLBRIGHT_WALL = 16;

export function parseWorld(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const r = new Reader(bytes);
  const version = r.i32();

  // FileMetadata：magic(8) + revision(4) + flags(8) = 20 字节
  const magic = r.u64();
  if ((magic & 0xFFFFFFFFFFFFFFn) !== MAGIC) throw new Error("不是泰拉瑞亚世界文件（magic 不匹配）");
  const fileType = Number((magic >> 56n) & 0xFFn);
  r.u32(); r.u64();

  const sectionCount = r.i16();
  const positions = new Int32Array(sectionCount);
  for (let i = 0; i < sectionCount; i++) positions[i] = r.i32();

  const tileTypeCount = r.u16();
  const importance = new Uint8Array(tileTypeCount);
  {
    let b = 0, bit = 128;
    for (let i = 0; i < tileTypeCount; i++) {
      if (bit === 128) { b = r.byte(); bit = 1; } else { bit <<= 1; }
      if ((b & bit) === bit) importance[i] = 1;
    }
  }

  // ---- 头部（section 0）----
  r.seek(positions[0]);
  const name = r.str();
  let seed = "", genVersion = 0n;
  if (version >= 179) {
    seed = version === 179 ? String(r.i32()) : r.str();
    genVersion = r.u64();
  }
  const uuid = version >= 181 ? r.bytes(16) : null;
  const worldId = r.i32();
  const left = r.i32(), right = r.i32(), top = r.i32(), bottom = r.i32();
  const h = r.i32(); // maxTilesY
  const w = r.i32(); // maxTilesX
  const gameMode = version >= 209 ? r.i32() : 0; // 0 普通 1 专家 2 大师 3 旅途

  // worldSurface / rockLayer：位置取决于版本，不能写死 102（WorldFile.cs:2007-2097 LoadWorldFlags）。
  //   GameMode：v>=209 是 int32，112..208 是 1 bool，v==208 再多 1 bool
  //   世界旗标：v>=222 drunk / 227 getGood / 238 tenth / 239 dontStarve / 241 notTheBees
  //             / 249 remix / 266 noTraps / 267 zenith / 302 skyblock，各 1 字节
  //   CreationTime：v>=141 才读 8 字节；LastPlayed：v>=284 才有
  //   之后固定 77 字节：moonType(1)+treeX(12)+treeStyle(16)+caveBackX(12)+caveBackStyle(16)
  //                     +ice/jungle/hell(12)+spawnXY(8)
  // 写死 102 在 v274 的 FTW 世界上会把 f64 读进旗标中间，得到 ~1e-307。
  let worldSurface = 0, rockLayer = 0;
  // 森林树的树冠变体（WorldFile.cs:2077-2083）：moonType(1) 之后依次是 treeX[3] 与 treeStyle[4]。
  // treeStyle 决定森林树冠用哪套 Tree_Tops（WorldGen.cs:63320-63347）：0→style 0、5→style 10、其余→5+n。
  let treeX = new Int32Array(3), treeStyle = new Int32Array(4), treeTops = new Int32Array(13);
  try { treeTops = readTreeTops(r.dv, positions[0], positions[1]); } catch { treeTops = new Int32Array(13); }
  {
    const save = r.p;
    // 注意：save 已经在 gameMode 之后（v>=209 的 4 字节已经读掉），所以这里不再加 4。
    let flagsOff = 0;
    if (version < 209 && version >= 112) { flagsOff += 1; if (version === 208) flagsOff += 1; }
    for (const v of [222, 227, 238, 239, 241, 249, 266, 267, 302]) if (version >= v) flagsOff += 1;
    if (version >= 141) flagsOff += 8;
    if (version >= 284) flagsOff += 8;
    try {
      r.seek(save + flagsOff);
      r.seek(r.p + 1);                 // moonType
      treeX = new Int32Array([r.i32(), r.i32(), r.i32()]);
      treeStyle = new Int32Array([r.i32(), r.i32(), r.i32(), r.i32()]);
      // 不自作聪明做范围校验：SourceMap 那类调试世界确实会写出超宽的 treeX（如 3004/7318/9405），
      // 客户端读到的就是这些值，渲染结果按它们分档才对得上。越界样式在选取贴图时再回落。
    } catch { treeX = new Int32Array(3); treeStyle = new Int32Array(4); }
    try {
      r.seek(save + flagsOff + 77);
      const ws = r.f64();
      const rl = r.f64();
      if (ws > 0 && ws < h && rl > ws && rl < h) { worldSurface = ws; rockLayer = rl; }
    } catch { /* 结构异常时留 0，调用方会退回按列推断 */ }
    r.seek(save);
  }

  // ---- 瓦片（section 1）----
  r.seek(positions[1]);
  const n = w * h;
  const type = new Uint16Array(n);
  const wall = new Uint8Array(n);
  const liquid = new Uint8Array(n);
  const flags = new Uint8Array(n);
  const aux = new Uint8Array(n); // 方块涂料
  const fx = new Int16Array(n), fy = new Int16Array(n); // 重要方块存的帧坐标（图集坐标）
  const stored = new Uint8Array(n);                       // 该格是否带存盘帧
  const fnum = new Uint8Array(n);                         // tile.frameNumber()：0..2 变体
  const slope = new Uint8Array(n);                        // 斜坡：0 无 / 1 左上 / 2 右上 / 3 左下 / 4 右下
  const half = new Uint8Array(n);                         // 半砖：0/1
  const wfx = new Uint8Array(n), wfy = new Uint8Array(n); // 墙帧（已除以 36 的索引）
  const waux = new Uint8Array(n);                         // 墙涂料
  const wire = new Uint8Array(n);                         // 电线：1 红 2 蓝 4 绿 8 黄
  const coat = new Uint8Array(n);                         // 涂层：2 回声方块 4 回声墙 8 发光方块 16 发光墙

  let maxType = 0, activeCount = 0;
  const iTmp = new Int32Array(1);

  for (let x = 0; x < w; x++) {
    const base = x * h;
    let y = 0;
    while (y < h) {
      let f = 0;
      let t = 0, wv = 0, lv = 0, av = 0, wav = 0;

      const b4 = r.byte();
      let b1 = 0, b2 = 0, b3 = 0;
      if (b4 & 1) { b1 = r.byte(); if (b1 & 1) { b2 = r.byte(); if (b2 & 1) b3 = r.byte(); } }

      let frx = 0, fry = 0, hasFrame = 0, slopeV = 0, halfV = 0;
      if (b4 & 2) {
        f |= F_ACTIVE;
        if (b4 & 0x20) { const lo = r.byte(); const hi = r.byte(); t = (hi << 8) | lo; } else t = r.byte();
        if (t > maxType) maxType = t;
        if (importance[t]) { frx = r.i16(); fry = r.i16(); hasFrame = 1; }
        if (b2 & 8) av = r.byte();
      }
      if (b4 & 4) {
        wv = r.byte();
        if (wv > 400) wv = 0;
        if (b2 & 16) { wav = r.byte(); if (wav > 30) wav = 0; } // 墙涂料
      }
      const lk = (b4 & 0x18) >> 3;
      if (lk) {
        lv = r.byte();
        if (b2 & 0x80) f |= F_SHIMMER;
        else if (lk > 1) f |= ((lk & 3) << F_LIQUID_SHIFT);
      }
      // 斜坡 / 半砖：b1 的 0x70 位段，(1 = 半砖, 2..5 = slope 1..4)——WorldFile.cs:2657-2667
      if (b1 > 1) {
        const s5 = (b1 & 0x70) >> 4;
        if (s5 === 1) { halfV = 1; f |= F_HALF; }
        else if (s5 > 1) { slopeV = s5 - 1; if (slopeV > 4) slopeV = 0; else f |= (slopeV & 3) << F_SLOPE_SHIFT; }
      }
      // 电线位：b1 & 0x02 红 / 0x04 蓝 / 0x08 绿；b2 & 0x20 黄（Terraria\IO\WorldFile.cs:2643-2683）
      let wb = 0;
      if (b1 & 2) wb |= 1;
      if (b1 & 4) wb |= 2;
      if (b1 & 8) wb |= 4;
      if (b2 & 0x20) wb |= 8;
      if (b2 > 1) {
        if (b2 & 4) f |= F_INACTIVE;
        if (b2 & 0x40) { const hiWall = r.byte(); wv = ((hiWall << 8) | wv) & 0xffff; if (wv > 400) wv = 0; }
      }
      // 注意：1.4.5+ 的世界文件【不存】墙帧/方块帧——存盘的是 Framing 算完的结果之外的原始数据，
      // 载入后由 Framing.WallFrame / WorldGen.TileFrame 重算。所以这里不解析帧号，wfx/wfy/fnum 置 0；
      // 方块帧由 client/src/world/framing.js 解释器现算，墙帧目前用 (0,0)（Framing.WallFrame 尚未移植）。
      const wfxi = 0, fn = 0, wfyi = 0;
      // 第三子字节 b3（原版命名 b4）= 涂层：2 回声方块 / 4 回声墙 / 8 发光方块 / 16 发光墙
      const coatv = b3;

      let run = (b4 & 0xC0) >> 6;
      if (run === 1) run = r.byte();
      else if (run >= 2) run = r.i16();
      else run = 0;

      if (f & F_ACTIVE) activeCount += run + 1;

      const end = Math.min(y + run, h - 1);
      for (let k = y; k <= end; k++) {
        const j = base + k;
        flags[j] = f; type[j] = t; wall[j] = wv; liquid[j] = lv; aux[j] = av;
        fx[j] = frx; fy[j] = fry; stored[j] = hasFrame; fnum[j] = fn; wfx[j] = wfxi; wfy[j] = wfyi; waux[j] = wav;
        slope[j] = slopeV; half[j] = halfV;
        wire[j] = wb; coat[j] = coatv;
      }
      y = end + 1;
    }
  }

  return {
    version, fileType, name, seed, genVersion: genVersion.toString(), worldId, gameMode,
    uuid: uuid ? Array.from(uuid).map(b => b.toString(16).padStart(2, "0")).join("") : null,
    bounds: { left, right, top, bottom },

    w, h, sectionCount, tileTypeCount, maxType, activeCount, worldSurface, rockLayer, treeX, treeStyle, treeTops,
    tiles: { type, wall, liquid, flags, aux, waux, fnum, wfx, wfy, wire, slope, half, coat },
    frames: { x: fx, y: fy, stored },
    importance,
    positions,
  };
}

// ---- 岩浆烧草（Liquid.DelWater 的模拟副作用）----
// 原版 Liquid.cs:1540-1572：岩浆活跃格每次 UpdateLiquid 会扫 3×3，把草皮/丛林草变成泥土、
// 蘑菇草/淤泥草变成淤泥。.wld 只存结果，所以静止世界里「岩浆边上还有草」是真实数据——
// 渲染时按原版规则把它投影成烧过的样子，不改写文件。只处理这 10 个 ID：
const LAVA_BURN_TO_DIRT = new Set([2, 23, 109, 199, 477, 492]);  // 草皮/丛林草/…
const LAVA_BURN_TO_MUD = new Set([60, 70, 661, 662]);            // 蘑菇草/淤泥草/…

/** 在内存里应用岩浆烧草，返回被改写的格数。默认只在离线查看器里跑。 */
export function applyLavaBurn(world) {
  const { w, h, tiles, frames } = world;
  const { type, liquid, flags } = tiles;
  let burned = 0;
  const hit = (j) => {
    const t = type[j];
    let nt = -1;
    if (LAVA_BURN_TO_DIRT.has(t)) nt = 0;
    else if (LAVA_BURN_TO_MUD.has(t)) nt = 59;
    if (nt < 0) return;
    type[j] = nt;
    if (tiles.fnum) tiles.fnum[j] = 0;
    if (frames && frames.stored && frames.stored[j]) { frames.stored[j] = 0; frames.x[j] = 0; frames.y[j] = 0; }
    burned++;
  };
  for (let x = 0; x < w; x++) {
    const base = x * h;
    for (let y = 0; y < h; y++) {
      const i = base + y;
      if (!liquid[i]) continue;
      if (((flags[i] >> F_LIQUID_SHIFT) & 3) !== 2) continue;         // 2 = 岩浆
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        if (nx < 0 || nx >= w) continue;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          const j = nx * h + ny;
          if (!(flags[j] & F_ACTIVE)) continue;
          hit(j);
        }
      }
    }
  }
  return burned;
}

export function tileAt(world, x, y) {
  if (x < 0 || y < 0 || x >= world.w || y >= world.h) return null;
  const i = x * world.h + y;
  const f = world.tiles.flags[i];
  return {
    active: (f & F_ACTIVE) !== 0,
    type: world.tiles.type[i],
    wall: world.tiles.wall[i],
    liquid: world.tiles.liquid[i],
    liquidKind: (f & F_SHIMMER) ? 4 : ((f >> F_LIQUID_SHIFT) & 3),
    halfBrick: world.tiles.half ? world.tiles.half[i] === 1 : (f & F_HALF) !== 0,
    slope: world.tiles.slope ? world.tiles.slope[i] : ((f >> F_SLOPE_SHIFT) & 3),
    inactive: (f & F_INACTIVE) !== 0,
    wire: world.tiles.wire ? world.tiles.wire[i] : 0,
    coat: world.tiles.coat ? world.tiles.coat[i] : 0,
  };
}
