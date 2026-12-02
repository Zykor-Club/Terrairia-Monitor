// 小地图配色以 mapstyle.js 为基准。原版出典为 Terraria/Map/MapHelper.cs：
// CreateMapTile :1901，GetTileType :1926，GetWallType :1988，GetBackgroundType :2028，
// GetMapTileXnaColor :1877，MapColor :1824，CalcSkyGradient :2079。
import {
  TILE_LOOKUP, WALL_LOOKUP, COLORS, LIQUID_POS, DIRT_POS, ROCK_POS, HELL_POS,
} from './map-colors.js';
import { tileOption, wallOption, mapTilePaletteType } from './map-options.js';
import { mapColor, skyIndex } from './mapstyle.js';
import { createLighting } from './light.js';
import {
  F_ACTIVE, F_INACTIVE, F_LIQUID_SHIFT, F_SHIMMER,
  COAT_INVISIBLE_BLOCK, COAT_INVISIBLE_WALL,
} from './wld.js';

const STRIP = 128;
const BIG_CELLS = 4_000_000;
// compute 自带 28 格外扩，ambientAt 额外读取紧邻一格的液量。
const LIGHT_INPUT_MARGIN = 29;
// light.js 常规场景中任一光源 <= 4、各介质衰减 <= 0.94。
// 扫线只取最大值，路径上的衰减累计，两轮不会重置衰减。4 * 0.94^96
// 已低于 0.0185 截止值；compute 自带的外扩也覆盖了扫线末端 18 格的裁剪。
const LIGHT_HALO = 96;
const ACTIVE_BITS = F_ACTIVE | F_INACTIVE;

function boundedLighting(scene = {}) {
  const inRange = (value, min, max) => value == null || (value >= min && value <= max);
  return inRange(scene.airLightDecay, 0, 1)
    && inRange(scene.solidLightDecay, 0, 1)
    && inRange(scene.demonTorch, -2, 2)
    && inRange(scene.mouseTextColor, -512, 512)
    && inRange(scene.shimmerDarken, -2, 2)
    && inRange(scene.truffleWaterAlpha, 0, 2)
    && (scene.discoRgb == null || (
      scene.discoRgb.length === 3 && Array.from(scene.discoRgb).every(v => inRange(v, -2, 2))
    ));
}

// 与 buildMapStyle 的 shrink(world, 2) 一致：按全局偶数格对齐，
// 活动 tile 取最后一个，墙和液量取最大值，涂层按位合并；
// 帧号与涂料跟着「最后一个活动格」一起搬 —— light.js 的自发光按 frameX/frameY 分支，
// 少了它们缩略世界一律按帧 0 判成点亮（熄灭的篝火/吊灯在小地图上会发光）。
function reduceRect(world, reduced, x0, y0, x1, y1) {
  const { w, h, tiles } = world;
  const out = reduced.tiles;
  const srcFrames = world.frames || tiles.frames;
  const dstFx = reduced.frames.x, dstFy = reduced.frames.y;
  const srcAux = tiles.aux, dstAux = out.aux;
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) {
      let flags = 0, type = 0, wall = 0, liquid = 0, coat = 0, bestSi = -1;
      for (let dy = 0; dy < 2 && y * 2 + dy < h; dy++) {
        for (let dx = 0; dx < 2 && x * 2 + dx < w; dx++) {
          const i = (x * 2 + dx) * h + y * 2 + dy;
          const f = tiles.flags[i];
          if ((f & ACTIVE_BITS) === F_ACTIVE) {
            flags = f;
            type = tiles.type[i];
            bestSi = i;
          }
          wall = Math.max(wall, tiles.wall[i]);
          liquid = Math.max(liquid, tiles.liquid[i]);
          if (tiles.coat) coat |= tiles.coat[i];
        }
      }
      const i = x * reduced.h + y;
      out.flags[i] = flags;
      out.type[i] = type;
      out.wall[i] = wall;
      out.liquid[i] = liquid;
      out.coat[i] = coat;
      if (bestSi >= 0) {
        if (srcAux) dstAux[i] = srcAux[bestSi];
        if (srcFrames) { dstFx[i] = srcFrames.x[bestSi]; dstFy[i] = srcFrames.y[bestSi]; }
      }
    }
  }
}

// 第一步：只算「不乘光」的配色，缓存在 basePx 里；skyPx 标记天空背景格
// （原版 GetBackgroundType 给天空格的 newLight 固定 255，不参与乘光）。
// 时间变化时只需要重算光照再乘一遍，不用重新跑选色 —— 这是小地图从 1.5 s 整图重刷
// 降到百毫秒级的关键（选色要查 palette/option/涂料，比乘法贵一个量级）。
// 保留地图选色和 Uint8ClampedArray 的取整顺序，世界坐标直接交给选色规则。
function colorPixels(basePx, skyPx, world, x0, y0, x1, y1) {
  const { h, tiles: T } = world;
  const ground = world.worldSurface || 0;
  const rock = world.rockLayer || h - 192;
  const hell = h - 200;
  const frames = world.frames || T.frames;
  const context = { world, scene: null };
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = x * h + y;
      const f = T.flags[i], coat = T.coat?.[i] ?? 0;
      let palette = -1, option = 0, paint = 0;
      let sky = false;
      if ((f & ACTIVE_BITS) === F_ACTIVE && !(coat & COAT_INVISIBLE_BLOCK)) {
        const type = T.type[i];
        const skipWeb = (type === 51 || type === 697) && ((x + y) & 1) === 0;
        if (!skipWeb && !(type === 19 && frames && frames.y[i] === 864)) {
          const fx = frames ? frames.x[i] : 0, fy = frames ? frames.y[i] : 0;
          palette = TILE_LOOKUP[mapTilePaletteType(type, fx)];
          option = tileOption(type, x, y, fx, fy, context);
          paint = T.aux[i];
        }
      }
      if (palette === -1) {
        const wall = T.wall[i];
        if (T.liquid[i] > 32) {
          palette = LIQUID_POS + ((f & F_SHIMMER) ? 3 : Math.max(0, ((f >> F_LIQUID_SHIFT) & 3) - 1));
        } else if (wall > 0 && !(coat & COAT_INVISIBLE_WALL)) {
          palette = WALL_LOOKUP[wall];
          option = wallOption(wall, x, y, 0);
          paint = T.waux[i];
        } else if (y < ground) {
          palette = skyIndex(y, ground);
          sky = true;
        } else {
          palette = y >= hell ? HELL_POS : y < rock ? DIRT_POS : ROCK_POS;
        }
      }
      const c = (palette + option) * 4;
      let r = COLORS[c], g = COLORS[c + 1], b = COLORS[c + 2];
      if (paint > 0) [r, g, b] = mapColor(r, g, b, paint, palette);
      const o = i * 4;
      basePx[o] = r;
      basePx[o + 1] = g;
      basePx[o + 2] = b;
      basePx[o + 3] = 255;
      skyPx[i] = sky ? 1 : 0;
    }
  }
}

// 第二步：把缓存的配色乘上光照，写进 rect 大小的 ImageData。
// 逐字节取整顺序与旧 paintPixels 完全一致（Uint8ClampedArray 负责四舍五入 + 截断）。
function shadePixels(px, basePx, skyPx, world, x0, y0, x1, y1, light, floor) {
  const { h } = world;
  const shade = 1 - floor;
  let o = 0;
  for (let y = y0; y < y1; y++) {
    const lightRow = light ? (Math.floor(y / light.scale) - light.y) * light.w : 0;
    for (let x = x0; x < x1; x++, o += 4) {
      const i = x * h + y, b0 = i * 4;
      let r = basePx[b0], g = basePx[b0 + 1], b = basePx[b0 + 2];
      if (light && !(skyPx && skyPx[i])) {
        const j = (lightRow + Math.floor(x / light.scale) - light.x) * 4;
        r = Math.min(255, r * (255 * floor + light.px[j] * shade) * 0.0039215686);
        g = Math.min(255, g * (255 * floor + light.px[j + 1] * shade) * 0.0039215686);
        b = Math.min(255, b * (255 * floor + light.px[j + 2] * shade) * 0.0039215686);
      }
      px[o] = r;
      px[o + 1] = g;
      px[o + 2] = b;
      px[o + 3] = 255;
    }
  }
}

/**
 * 创建可复用的地图画布，首次显示前调用 paintAll()。
 * paintRect 接收需更新的输出像素范围。瓦片变更可能影响区外的光照或
 * 树木、仙人掌选色，调用方将受影响的区域也列为脏区。
 * setTime 与贴图渲染器的时钟独立。变更后调用 paintAll() 统一刷新。
 */
export function createMapStylePainter(world, opts = {}) {
  const { w, h } = world;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const useLight = opts.light !== false;
  const floor = Math.max(0, Math.min(0.9, opts.lightFloor ?? 0.3));
  const scale = useLight && w * h > BIG_CELLS ? 2 : 1;
  const lw = Math.ceil(w / scale), lh = Math.ceil(h / scale);
  const strip = STRIP / scale;
  const n = lw * lh;
  // 保留全量版半分辨率世界的字段布局，包含它使用的默认场景及深度。
  const lightWorld = scale === 1 ? world : {
    w: lw, h: lh, tiles: {
      flags: new Uint8Array(n), type: new Uint16Array(n), wall: new Uint16Array(n),
      liquid: new Uint8Array(n), coat: new Uint8Array(n), aux: new Uint8Array(n),
    },
    frames: { x: new Int16Array(n), y: new Int16Array(n) },
  };
  const lighting = useLight ? createLighting(lightWorld) : null;
  const total = { rects: 0, cells: 0, ms: 0, lightMs: 0, fulls: 0, relights: 0, relightMs: 0 };
  // 不乘光的配色缓存（每像素 4 字节）+ 天空格标记。时间是 3 s 级变化，
  // 选色（palette/option/涂料）每次重跑太贵，缓存下来只重算光照。
  const basePx = new Uint8ClampedArray(w * h * 4);
  const skyPx = new Uint8Array(w * h);

  // 算一块光照并把它乘进画布的像素矩形。纵向边界沿用 128 行条带（两轮扫线的结果
  // 依赖条带边界），横向可以任意切 —— 与 paintRect 的局部重画是同一套边界语义。
  function lightRect(lx0, ly, lx1, lyEnd, px0, py0, px1, py1) {
    const lightStart = performance.now();
    let light = null;
    if (lighting) {
      const { px } = lighting.compute(lx0, ly, lx1 - lx0, lyEnd - ly);
      light = { px, x: lx0, y: ly, w: lx1 - lx0, scale };
    }
    const img = ctx.createImageData(px1 - px0, py1 - py0);
    shadePixels(img.data, basePx, skyPx, world, px0, py0, px1, py1, light, floor);
    ctx.putImageData(img, px0, py0);
    return performance.now() - lightStart;
  }

  // recolor=false 表示「只重算光照」：世界格没变，配色缓存仍然有效（时间变化走这条路）。
  function paint(x0, y0, x1, y1, recolor = true) {
    const started = performance.now();
    let lightMs = 0;
    if (recolor) colorPixels(basePx, skyPx, world, x0, y0, x1, y1);
    // 特殊场景可能把衰减推到 1 或以上。此时保留所触及条带的全宽光照。
    const local = lighting && boundedLighting(lightWorld.lightingScene ?? {});
    const lx0 = local ? Math.max(0, Math.floor(x0 / scale) - LIGHT_HALO) : 0;
    const lx1 = local ? Math.min(lw, Math.ceil(x1 / scale) + LIGHT_HALO) : lw;
    const firstStrip = Math.floor(y0 / STRIP) * strip;
    if (scale === 2) {
      const reduceStart = performance.now();
      const lastStripEnd = Math.min(lh, Math.ceil(y1 / STRIP) * strip);
      reduceRect(world, lightWorld,
        Math.max(0, lx0 - LIGHT_INPUT_MARGIN), Math.max(0, firstStrip - LIGHT_INPUT_MARGIN),
        Math.min(lw, lx1 + LIGHT_INPUT_MARGIN), Math.min(lh, lastStripEnd + LIGHT_INPUT_MARGIN));
      lightMs += performance.now() - reduceStart;
    }
    for (let ly = firstStrip; ly * scale < y1; ly += strip) {
      const lyEnd = Math.min(lh, ly + strip);
      const top = Math.max(y0, ly * scale), bottom = Math.min(y1, lyEnd * scale);
      lightMs += lightRect(lx0, ly, lx1, lyEnd, x0, top, x1, bottom);
    }
    const ms = performance.now() - started;
    total.cells += (x1 - x0) * (y1 - y0);
    total.ms += ms;
    total.lightMs += lightMs;
    return { ms, lightMs };
  }

  function paintAll() {
    const result = paint(0, 0, w, h);
    total.fulls++;
    return result;
  }

  // 世界格不变、只换时刻：整图重算光照再乘一遍缓存配色。
  // 2.5 M 格 × 两轮扫线要一秒以上，所以按「条带 × 竖向切片」排队，交给 relightStep 分帧消化。
  const RELIGHT_SLAB = 256;          // 一次算多少列光照（半分辨率格）
  // 切片两侧要带上的列数：光源衰减到 cutoff 的距离约 88 格，实测 48 格已足够
  // （tools/check-mapstyle-dirty 的「分片重算」断言逐字节相等）；取小值能明显降峰值耗时。
  const RELIGHT_HALO = 96;
  let relightSlabs = null;

  function planRelight() {
    relightSlabs = [];
    for (let ly = 0; ly * scale < h; ly += strip) {
      const lyEnd = Math.min(lh, ly + strip);
      for (let lx = 0; lx < lw; lx += RELIGHT_SLAB) {
        relightSlabs.push([lx, Math.min(lw, lx + RELIGHT_SLAB), ly, lyEnd]);
      }
    }
    total.relights++;
    return relightSlabs.length;
  }

  // 消化一片；返回还剩多少片。budgetMs 用来把一次 1 s 的重算摊成几十帧。
  function relightStep(budgetMs = 8) {
    if (!relightSlabs || !relightSlabs.length) return 0;
    const started = performance.now();
    while (relightSlabs.length) {
      const [lx0, lx1, ly, lyEnd] = relightSlabs.shift();
      const px0 = lx0 * scale, px1 = Math.min(w, lx1 * scale);
      const py0 = ly * scale, py1 = Math.min(h, lyEnd * scale);
      // 切片两侧各带 LIGHT_HALO 列一起算，否则切片边界外的光源会被切掉（与 paintRect 同一约定）。
      // 着色仍然只写 px0..px1，保证边界处像素与整图计算逐字节一致。
      const hx0 = Math.max(0, lx0 - RELIGHT_HALO), hx1 = Math.min(lw, lx1 + RELIGHT_HALO);
      total.lightMs += lightRect(hx0, ly, hx1, lyEnd, px0, py0, px1, py1);
      if (performance.now() - started >= budgetMs) break;
    }
    return relightSlabs.length;
  }

  // 同步跑完（自检和一次性刷新用）。
  function relightAll() {
    const started = performance.now();
    planRelight();
    while (relightStep(1e9)) { /* 吃完全部切片 */ }
    const ms = performance.now() - started;
    total.relightMs += ms;
    return { ms };
  }

  function paintRect(x0, y0, x1, y1) {
    if ([x0, y0, x1, y1].some(Number.isNaN)) return { ms: 0, lightMs: 0 };
    x0 = Math.max(0, Math.floor(x0));
    y0 = Math.max(0, Math.floor(y0));
    x1 = Math.min(w, Math.ceil(x1));
    y1 = Math.min(h, Math.ceil(y1));
    if (!(x0 < x1 && y0 < y1)) return { ms: 0, lightMs: 0 };
    const result = paint(x0, y0, x1, y1);
    total.rects++;
    return result;
  }

  return {
    canvas, paintAll, paintRect, relightAll, planRelight, relightStep,
    relightPending: () => (relightSlabs ? relightSlabs.length : 0),
    stats: () => ({ ...total }),
    setTime: hours => lighting?.setTime(hours),
  };
}
