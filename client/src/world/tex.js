// 真实贴图分块渲染：把 .wld 的一段（64×64 格）画成 1024×1024 的离屏 canvas 并缓存。
// 贴图来自 client/assets/{tiles,walls}/<id>.png（由 tools/build-sprites.cjs 从 XNB 转出）。
// 选帧见 frames.js，涂料见 paint.js；帧/涂料的依据见 docs/06-离线渲染.md。
import { tileSource } from './frames.js';
import { createFraming } from './framing.js';
import { createWallFraming } from './wallframe.js';
import { tintImageData, tintImageDataSpecial } from './paint-shader.js';
import { tileSpecialSettings, getTreeFoliageSettings } from './paint-settings.js';
import { TILE_COLORS, WALL_COLORS } from './tile-colors.js';
import { paintColor } from './paint.js';
import { createWaterfallPlanner, drawWaterfalls, waterfallSourceAt } from './waterfall.js';
import { computeLiquid, DEFAULT_OPACITY, liquidAtlasFrame } from './liquid.js';
import { waveOffset } from './water-waves.js';
import { visualTicks, shimmerBaseColor, shimmerGlitterColor, shimmerFrame } from './shimmer.js';
import { createTorchAtlasCache, TORCH_PATCH, torchDiscoPhase, torchPhase, torchSeed, torchStep } from './torch-anim.js';
import { createTileAnimationCache, hasTileAnimation, tileAnimationFrame, tileAnimationFits, tileAnimationSource, tileAnimationTick, tileCanAnimate,
  createTileDustStamps, DUST_LIMIT, DUST_REACH, sampleTileDust, tileDustEmitter, pylonStyle, pylonCrystalFrame, createPylonCrystalCache,
  waterfallDustEvents, sampleWaterfallDust, WATERFALL_DUST_WINDOW, WATERFALL_DUST_LIMIT,
  tileWindKind, tileWindOffsets, isWindVine, WIND_VINE_DEPTH, campfireGlowFrame, createCampfireGlowCache } from './tile-anim.js';
import { createLighting } from './light.js';
import { TILE_BLOCK_LIGHT } from './light-block.js';
import { collectTreeDraws, treeBiomeAt, TREE_TYPES } from './trees.js';
import { minecartSource, minecartAnim, minecartLeftDecoration, minecartRightDecoration, minecartBumper, trackColors } from './minecart.js';
import { createBackground } from './background.js';
import { COLORS, SKY_POS } from './map-colors.js';
import { SOLID, PLATFORMS, SMOOTH_HALF, IGNORE_HALF_BRICKS, NOT_REALLY_SOLID } from './merge-sets.js';
import { MAIN, SETS } from './vanilla-sets.js';
import { F_ACTIVE, F_HALF, F_INACTIVE, F_LIQUID_SHIFT, F_SHIMMER, F_SLOPE_SHIFT, COAT_INVISIBLE_BLOCK, COAT_INVISIBLE_WALL, COAT_FULLBRIGHT_BLOCK, COAT_FULLBRIGHT_WALL } from './wld.js';
import { tileAppearanceType, plantDrawData, cattailSpan, WATER_PLANTS } from './tile-render-rules.js';

const TILE = 16;        // 一格 = 16×16 px
const CHUNK = 64;       // 一块 = 64×64 格
const MAX_CHUNKS = 64;  // 缓存上限（64 块 ≈ 4MB/块，最多约 256MB）
const MAX_TINTS = 6000; // 涂料着色小图缓存上限

const SHEET_BASE = new URL('../../assets/', import.meta.url);
// TileDrawing.cs:4509–4515 / TileID.cs:219。可空 bool 集合的显式 true 项。
const FORCE_SOLID_LAYER = new Set([11, 470, 475, 78, 579]);
const solidDrawLayer = t => MAIN.tileSolid[t] || FORCE_SOLID_LAYER.has(t);

// LiquidRenderer.cs:683–760。前两段各 48 列，分别存白色形状和闪点强度。
const SHIMMER_STRIDE = 48;

function shimmerContext(w, h, read = false) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas.getContext('2d', read ? { willReadFrequently: true } : undefined);
}

function shimmerSparkleAtlas(image) {
  const scratch = shimmerContext(SHIMMER_STRIDE, image.height, true);
  scratch.drawImage(image, SHIMMER_STRIDE, 0, SHIMMER_STRIDE, image.height, 0, 0, SHIMMER_STRIDE, image.height);
  const { data } = scratch.getImageData(0, 0, SHIMMER_STRIDE, image.height);
  const alpha = new Uint8ClampedArray(data.length / 4);
  // 原图是灰阶。加色时用 RGB 强度乘纹素 alpha。
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4] * data[i * 4 + 3] / 255;
  return alpha;
}

function createShimmerPatch(tiles, partial) {
  if (!tiles.length && !partial.length) return null;
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  for (const L of [...tiles, ...partial]) {
    x = Math.min(x, L.x); y = Math.min(y, L.y);
    right = Math.max(right, L.x + 1); bottom = Math.max(bottom, L.y + 1);
  }
  const w = right - x, h = bottom - y;
  const base = shimmerContext(w * TILE, h * TILE);
  base.imageSmoothingEnabled = false;
  const glitters = [[], []];
  for (const L of tiles) {
    L.dx = (L.x - x) * TILE + L.ox;
    L.dy = (L.y - y) * TILE + L.oy;
    // :718–719 用源框判边帧，不用 IsSurfaceLiquid。边帧即使落在奇数格也参加闪点趟。
    const edge = L.sx !== 16 || L.sy % 80 !== 48;
    if (!edge && ((L.x + L.y) & 1)) continue;
    glitters[Number(edge)].push(L);
  }
  return { x, y, w, h, tiles, partial, base, glitters, phase: -1 };
}

export function createTexRenderer(world, { torchAnimation = false, tileAnimation = torchAnimation, dustAnimation = torchAnimation, waterfall = false, liquidAnimation = false } = {}) {
  const query = new URLSearchParams(globalThis.location?.search);
  // 雨云型降水和液池溢流是两种效果。密集雨云可生成整条半透明雨幕，默认只显示溢流。
  const fallRain = (query.get('rain') ?? query.get('waterfallrain')) === '1';
  const falls = waterfall && query.get('waterfall') !== '0' ? createWaterfallPlanner(world, { rain: fallRain }) : null;
  let fallPlan;
  let lastFalls = { drawn: 0, sources: 0, ms: 0, visible: 0, candidates: 0, rain: 0 };
  const shimmerEnabled = query.get('shimmer') !== '0';
  const shimmerClock = shimmerEnabled && query.get('anim') !== '0';
  const liveLiquids = liquidAnimation && query.get('anim') !== '0' && query.get('liquidanim') !== '0';
  const motionSheets = new WeakMap();
  const waterfallRawLight = new WeakMap();

  function hasLiquidMotion(L, image) {
    if (!image || L.isSurface || L.sx < 0 || L.sy < 0 || L.sy + L.sh > 80
      || L.sx + L.sw > image.width || image.height < 1280) return false;
    let table = motionSheets.get(image);
    if (!table) {
      // 原版图集中央的一大块是纯色，不必随动画重画。积分表只建一次。
      const g = shimmerContext(image.width, 1280, true);
      g.drawImage(image, 0, 0);
      const { data } = g.getImageData(0, 0, image.width, 1280);
      const stride = image.width + 1, frameSize = image.width * 80 * 4;
      const varied = new Uint16Array(stride * 81);
      for (let y = 0; y < 80; y++) {
        let row = 0;
        for (let x = 0; x < image.width; x++) {
          const start = (y * image.width + x) * 4;
          let changed = false;
          for (let k = 1; k < 16 && !changed; k++) {
            const other = start + k * frameSize;
            for (let c = 0; c < 4; c++) if (data[start + c] !== data[other + c]) changed = true;
          }
          row += Number(changed);
          varied[(y + 1) * stride + x + 1] = row + varied[y * stride + x + 1];
        }
      }
      table = { stride, varied };
      motionSheets.set(image, table);
    }
    const { varied, stride } = table;
    const { sx, sy, sw, sh } = L, left = sy * stride + sx, right = left + sw, down = sh * stride;
    return varied[right + down] - varied[left + down] - varied[right] + varied[left] > 0;
  }

  function createLiquidLayer(items, x0, y0) {
    if (!items.length) return null;
    let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity, kinds = 0;
    for (const L of items) {
      x = Math.min(x, L.x); y = Math.min(y, L.y);
      right = Math.max(right, L.x + 1); bottom = Math.max(bottom, L.y + 1);
      kinds |= L.type === 0 ? 1 : 2;
    }
    const ctx = shimmerContext((right - x) * TILE, (bottom - y) * TILE);
    const mask = shimmerContext(ctx.canvas.width, ctx.canvas.height);
    mask.imageSmoothingEnabled = false;
    for (const L of items) {
      L.dx = (L.x - x) * TILE + L.ox;
      L.dy = (L.y - y) * TILE + L.oy;
      mask.globalAlpha = Math.min(1, L.opacity * DEFAULT_OPACITY[L.type]);
      mask.drawImage(L.image, L.sx, L.drawSy ?? L.sy, L.sw, L.sh, L.dx, L.dy, L.sw, L.sh);
    }
    return { ctx, mask: mask.canvas, dx: (x - x0) * TILE, dy: (y - y0) * TILE, x, y,
      w: right - x, h: bottom - y, items, kinds, lastKey: -1, light: null };
  }

  function paintLiquidLayer(layer, regular, slow) {
    const key = (layer.kinds & 1 ? regular : 0) + (layer.kinds & 2 ? 16 * slow : 0);
    if (layer.lastKey === key) return false;
    const { ctx, light } = layer;
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    for (const L of layer.items) {
      const sy = L.drawSy ?? (L.sy + 80 * (L.type === 0 ? regular : slow));
      ctx.drawImage(L.image, L.sx, sy, L.sw, L.sh, L.dx, L.dy, L.sw, L.sh);
    }
    // LiquidRenderer.cs:651–672：贴图 RGB 先乘原始光，再乘 opacity。
    // 两种不透明度分开：普通水图集的 alpha 是二值，mask 另外乘液体的 0.6。
    if (light) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(light.canvas, light.sx, light.sy, light.w, light.h, -layer.dx, -layer.dy, light.w * TILE, light.h * TILE);
    }
    ctx.globalCompositeOperation = 'destination-in';
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(layer.mask, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    layer.lastKey = key;
    return true;
  }
  let shimmerAtlas;
  function prepareShimmer(image) {
    if (shimmerAtlas) return true;
    if (!image || image.width < 2 * SHIMMER_STRIDE || image.height < 1296) return false;
    shimmerAtlas = { base: image, sparkle: shimmerSparkleAtlas(image) };
    return true;
  }
  const renderType = (x, y, i) => tileAppearanceType(world, x, y, i);
  const framing = createFraming(world, renderType);
  const groundCache = new Int32Array(world.w).fill(-1);
  const bgPicker = createBackground(world);
  const bgTints = new Map();
  const SKY_ROWS = 256;   // 与 mapstyle.js 的 skyIndex 对齐（skyPosition 段长度）
  const wallFraming = createWallFraming(world);
  const sheets = new Map();   // 'tiles/1' → HTMLImageElement | null（null = 加载失败）
  const pendingSheets = new Map();
  const tints = new Map();    // 'key:sx,sy,sw,sh:paint' → canvas
  const treeSprites = new Map();
  const MAX_TREE_SPRITES = 256;
  const contactFrames = new Map(); // 靠液体的实体边缘复用已补透明像素的 16×16 帧

  function contactFrame(img, x, y, key) {
    const hit = contactFrames.get(key);
    if (hit) return hit;
    const c = document.createElement('canvas');
    c.width = c.height = TILE;
    const g = c.getContext('2d');
    g.drawImage(img, x, y, TILE, TILE, 0, 0, TILE, TILE);
    const data = g.getImageData(0, 0, TILE, TILE), px = data.data;
    const donors = [];
    for (let n = 0; n < TILE * TILE; n++) if (px[n * 4 + 3]) donors.push(n);
    if (!donors.length) return null;
    for (let n = 0; n < TILE * TILE; n++) {
      const i = n * 4;
      if (!px[i + 3]) {
        let best = 2 * TILE, nearest = donors[0];
        for (const p of donors) {
          const d = Math.abs((n % TILE) - (p % TILE)) + Math.abs(Math.floor(n / TILE) - Math.floor(p / TILE));
          if (d < best) { best = d; nearest = p; }
          if (best === 1) break;
        }
        for (let j = 0; j < 3; j++) px[i + j] = px[nearest * 4 + j];
      }
      px[i + 3] = 255;
    }
    g.putImageData(data, 0, 0);
    contactFrames.set(key, c);
    if (contactFrames.size > 128) contactFrames.delete(contactFrames.keys().next().value);
    return c;
  }
  let showEcho = false;       // 回声涂层是否可见（客户端默认 false，等于「回声视野」没开）
  const chunks = new Map();   // 'cx,cy' → { canvas, w, h }
  const building = new Set();
  const lighting = createLighting(world); // 光照（方案 B：天光+自发光，带亮度下限）
  const torchAtlas = torchAnimation ? createTorchAtlasCache() : null;
  const tileAtlas = tileAnimation ? createTileAnimationCache() : null;
  const pylonCrystal = createPylonCrystalCache();
  const campfireGlow = tileAtlas ? createCampfireGlowCache() : null;
  const torchFrames = world.frames || world.tiles.frames;
  const fallDust = falls && query.get('anim') !== '0' && query.get('waterfalldust') !== '0';
  let fallDustPlan, fallDustWindow = -1, fallDustEvents = [];
  let dustStamp = dustAnimation || fallDust ? createTileDustStamps() : null;
  if (dustStamp && query.get('dustatlas') === '1') {
    // 系统安装的 Dust 图集需使用者显式导出。缺图时保持内置像素剪影。
    const img = new Image();
    img.onload = () => {
      if (img.width === 1000 && img.height === 120) dustStamp = createTileDustStamps(img);
    };
    img.onerror = () => {};
    try { img.src = new URL('dust/0.png', SHEET_BASE).href; } catch {}
  }

  function torchAt(i) {
    const { type, flags, coat } = world.tiles;
    return type[i] === 4 && (flags[i] & F_ACTIVE) !== 0
      && (showEcho || !(coat?.[i] & COAT_INVISIBLE_BLOCK))
      && (!torchFrames?.stored?.[i] || (torchFrames.x[i] >= 0 && torchFrames.x[i] < 66));
  }

  function windKind(i, y) {
    const { type, flags, wall, liquid, coat } = world.tiles;
    if ((flags[i] & (F_ACTIVE | F_INACTIVE)) !== F_ACTIVE
      || (!showEcho && (coat?.[i] & COAT_INVISIBLE_BLOCK))) return 0;
    return tileWindKind(type[i], y, world.worldSurface, wall[i], liquid[i]);
  }

  function animationAt(i, y) {
    if (torchAtlas && torchAt(i)) return true;
    const { type, flags, coat } = world.tiles;
    return tileAtlas && (flags[i] & F_ACTIVE) && (showEcho || !(coat?.[i] & COAT_INVISIBLE_BLOCK))
      && (tileCanAnimate(type[i], torchFrames?.x?.[i] ?? 0, torchFrames?.y?.[i] ?? 0, Math.floor(i / world.h)) || windKind(i, y));
  }

  // 只有可能覆盖动画的普通液体移到前景补片，其他液体照常烘进地形。
  function animationForeground(liquids, torches, animatedTiles, pylons, x0, y0, w, h) {
    const x1 = x0 + w, y1 = y0 + h;
    const wetMask = new Set();
    const mark = (x, y) => {
      for (let gx = Math.max(x0, x - 1); gx < Math.min(x1, x + 2); gx++) {
        for (let gy = Math.max(y0, y - 1); gy < Math.min(y1, y + 2); gy++) wetMask.add(gx * world.h + gy);
      }
    };
    for (const t of torches) mark(t.x, t.y);
    for (const t of animatedTiles) mark(t.x, t.y);
    for (const p of pylons) {
      mark(p.x + 1, p.y);
      mark(p.x + 1, p.y + 2);
    }
    if (sheet('extra', 181)) {
      // 晶体可跨过块边界 2 列、3 行。只查可能与本块相交的外缘。
      const { type, flags } = world.tiles;
      const markPylon = (x, y) => {
        const i = x * world.h + y;
        if (type[i] !== 597 || !(flags[i] & F_ACTIVE) || !torchFrames?.stored?.[i]) return;
        if (pylonStyle(torchFrames.x[i], torchFrames.y[i]) < 0) return;
        mark(x + 1, y);
        mark(x + 1, y + 2);
      };
      for (let x = Math.max(0, x0 - 2); x < x1; x++) {
        for (let y = Math.max(0, y0 - 3); y < y0; y++) markPylon(x, y);
        if (x < x0) for (let y = y0; y < y1; y++) markPylon(x, y);
        if (y1 < world.h) markPylon(x, y1);
      }
    }
    // 相邻分块的火焰可以伸进来，液体也需要盖在它上方。
    for (let x = Math.max(0, x0 - 1); x <= Math.min(world.w - 1, x1); x++) {
      for (const y of [y0 - 1, y1]) if (y >= 0 && y < world.h && animationAt(x * world.h + y, y)) mark(x, y);
    }
    for (let y = y0; y < y1; y++) {
      for (const x of [x0 - 1, x1]) if (x >= 0 && x < world.w && animationAt(x * world.h + y, y)) mark(x, y);
    }
    if (!wetMask.size) return null;
    let left = x1, top = y1, right = x0, bottom = y0;
    for (const L of liquids) {
      if (!wetMask.has(L.x * world.h + L.y)) continue;
      left = Math.min(left, L.x); top = Math.min(top, L.y);
      right = Math.max(right, L.x + 1); bottom = Math.max(bottom, L.y + 1);
    }
    if (right <= left) return null;
    const canvas = document.createElement('canvas');
    canvas.width = (right - left) * TILE;
    canvas.height = (bottom - top) * TILE;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const dx = (left - x0) * TILE, dy = (top - y0) * TILE;
    ctx.translate(-dx, -dy);
    return { ctx, dx, dy, wetMask };
  }

  // 液体种类 → 贴图编号 Images/Misc/water_<i>
  // 索引含义：0 水、1 岩浆、2 蜂蜜、3 微光（与 DEFAULT_OPACITY 对齐）
  const WATER_STYLES = [0, 1, 11, 14];
  function waterStyle(type) { return WATER_STYLES[type] ?? 0; }
  let queue = [];
  let built = 0, buildMs = 0, failed = 0, lastLightMs = 0, lastView = null;
  // 贴图「晚到」反向索引（Codex seq 63 ROI 4）：sheetKey → 用过它的分块 key 集合。
  // 分块在贴图还没解码完时只能用平均色兜底；等这张图真的到了，把这些块标脏重建，
  // 画面才会从「一片色块」自然过渡成真实贴图，而不是永远停在兜底色。
  const sheetUsers = new Map();
  const sheetFails = new Map();   // sheetKey → 失败次数（≤2 次才重试，避免死循环）
  let lateRebuilds = 0, tintEvicts = 0;
  function addSheetUser(sheetKey, chunkKey) {
    let set = sheetUsers.get(sheetKey);
    if (!set) { set = new Set(); sheetUsers.set(sheetKey, set); }
    set.add(chunkKey);
  }
  function notifySheetReady(sheetKey) {
    const users = sheetUsers.get(sheetKey);
    if (!users || !users.size) return;
    let n = 0;
    for (const key of users) {
      const c = chunks.get(key);
      // 只重建「还在缓存里」的块：已经滚出视野/被 LRU 淘汰的块等下次进视野自然重建
      if (!c) continue;
      c.stale = true;
      const [cx, cy] = key.split(',').map(Number);
      if (!queue.some((q) => q.cx === cx && q.cy === cy)) queue.push({ cx, cy });
      if (++n >= 8) break;   // 一次最多补 8 块，别让贴图到达瞬间把主线程塞满
    }
    if (n) { lateRebuilds += n; pump(); }
  }
const drawLog = [];
  const phaseMs = { load: 0, tree: 0, wall: 0, tile: 0, liq: 0, lig: 0 };
  // 水面/水体动画：客户端 LiquidRenderer.Update（:826-842）每帧把 _frameState 加 windSpeed*25+6，
  // 取整就是动画帧号（16 帧循环，约 6 帧/秒），绘制时 sourceRectangle.Y += frame*80（:644-649）。
  // 我们按 167ms 一帧推进，只让「含液体的分块」过期重建，避免整屏重建。
  let animPhase = 0;

  function sheet(kind, id) {
    const key = kind + '/' + id;
    if (sheets.has(key)) return sheets.get(key);
    return null;
  }

  // 图集加载统计：只记「唯一贴图」的首次解码，这才是真的 CPU 成本；
  // build 里的 T.load 是各块等待的累计值，多块等同一张图会重复计入，不能当基准。
  const sheetStats = { requested: 0, loaded: 0, decodeMs: 0, bytes: 0 };
  function requestSheet(kind, id) {
    const key = kind + '/' + id;
    if (sheets.has(key)) return Promise.resolve(sheets.get(key));
    if (pendingSheets.has(key)) return pendingSheets.get(key);
    const t0 = performance.now();
    sheetStats.requested++;
    const p = new Promise((resolve) => {
      const img = new Image();
      img.__key = key;
      img.onload = () => {
        // onload 只代表数据到了；解码可能拖到第一次 drawImage。显式 decode() 把它挪到这里，
        // 否则「首块构建」里会混进解码抖动。
        const done = () => {
          sheets.set(key, img);
          sheetStats.loaded++;
          sheetStats.decodeMs += performance.now() - t0;
          sheetStats.bytes += img.width * img.height * 4;
          pendingSheets.delete(key);
          notifySheetReady(key);   // 晚到的贴图：把当初用兜底色画出来的块标脏
          resolve(img);
        };
        if (typeof img.decode === 'function') img.decode().then(done, done); else done();
      };
      img.onerror = () => {
        pendingSheets.delete(key);
        // 附加动效由本地游戏安装导出，缺图时保留基础方块。
        if (key === 'extra/181' || key === 'flames/15') {
          sheets.set(key, null);
          resolve(null);
          return;
        }
        const n = (sheetFails.get(key) || 0) + 1;
        sheetFails.set(key, n);
        failed++;
        // 网络/磁盘抖动导致的单次失败别写死成 null：最多重试 2 次，之后才认为是真缺图。
        // （写死 null 的话所有用到它的块会永远停在平均色兜底，看起来像「贴图没做」。）
        if (n <= 2) { setTimeout(() => { sheets.delete(key); }, 1500 * n); }
        else sheets.set(key, null);
        resolve(null);
      };
      try { img.src = new URL(key + '.png', SHEET_BASE).href; }
      catch (err) { img.onerror(err); }
    });
    pendingSheets.set(key, p);
    return p;
  }

  // 涂料着色：把 sprite 的 RGB 乘以涂料色，再用原 alpha 抠回形状（对应客户端 sprite 颜色 × paintColor）
  // 油漆：按 TileShader 的通道槽位逐像素调制（见 paint-shader.js），不是 multiply。
  // isWall=true 时负相漆（30）走墙档 pass44。
  // settings 非空 = 草地/树冠这类「特判组」类型：走 hue/sat 门控（paint-settings.js）
  function tinted(img, sx, sy, sw, sh, paint, isWall, settings) {
    const skey = settings ? (':s' + settings.minHue + ',' + settings.maxHue + ',' + settings.minSat + ',' + settings.maxSat + ',' + settings.hueTestOffset + (settings.invert ? 'i' : '')) : '';
    const key = img.__key + ':' + sx + ',' + sy + ',' + sw + ',' + sh + ':' + paint + (isWall ? ':w' : '') + skey;
    let c = tints.get(key);
    if (c) { tints.delete(key); tints.set(key, c); return c; }   // LRU 提尾
    // 满了淘汰最旧的四分之一：整表 clear() 会让常用的那几张反复重算（每次 getImageData 都不便宜）
    if (tints.size >= MAX_TINTS) {
      const drop = MAX_TINTS >> 2;
      let k = 0;
      for (const old of tints.keys()) { tints.delete(old); if (++k >= drop) break; }
      tintEvicts += k;
    }
    c = document.createElement('canvas');
    c.width = sw; c.height = sh;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = false;
    g.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    try {
      const id = g.getImageData(0, 0, sw, sh);
      if (settings) tintImageDataSpecial(id, paint, settings);
      else tintImageData(id, paint, !!isWall);
      g.putImageData(id, 0, 0);
    } catch (e) {
      // canvas 被跨域污染时退回乘色（至少不会整块黑）
      const pc = paintColor(paint);
      g.globalCompositeOperation = 'multiply';
      g.fillStyle = 'rgb(' + pc[0] + ',' + pc[1] + ',' + pc[2] + ')';
      g.fillRect(0, 0, sw, sh);
      g.globalCompositeOperation = 'destination-in';
      g.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      g.globalCompositeOperation = 'source-over';
    }
    tints.set(key, c);
    return c;
  }

  // 液种 0 水 / 1 岩浆 / 2 蜂蜜 / 3 微光 → 贴图编号（与 liquid.js 的 kind 对齐）
  const LIQ_TEX_STYLES = [0, 1, 11, 14];
  // 一块里出现的贴图编号（用于先加载再画）
  function collectNeeds(cx, cy, w, h) {
    const need = new Set();
    const { type, wall, flags, liquid } = world.tiles;
    const slopeAll = world.tiles.slope;
    for (let x = cx * CHUNK; x < cx * CHUNK + w; x++) {
      for (let y = cy * CHUNK; y < cy * CHUNK + h; y++) {
        const i = x * world.h + y;
        const f = flags[i];
        if (f & F_ACTIVE) {
          need.add('tiles/' + renderType(x, y, i));
          if (type[i] === 597) need.add('extra/181');
          if (campfireGlow && type[i] === 215
            && campfireGlowFrame(torchFrames?.x?.[i] ?? 0, torchFrames?.y?.[i] ?? 0, 0)) need.add('flames/15');
        }
        if (torchAtlas && type[i] === 4 && torchAt(i)) need.add('flames/0');
        if (wall[i]) need.add('walls/' + wall[i]);
        if (liquid[i]) {
          const kind = (f & F_SHIMMER) ? 3 : Math.max(0, ((f >> F_LIQUID_SHIFT) & 3) - 1);
          need.add('water/' + waterStyle(kind));
        }
        // 斜坡/半砖旁要「液体藏在方块背后」那一层（见 drawLiquidBehind），它用的是
        // Liquid_<n> / LiquidSlope_<n> 两套独立图集（TileDrawing.cs:4541/4548），不是 water_x.png。
        const slp = slopeAll ? slopeAll[i] : ((f >> F_SLOPE_SHIFT) & 3);
        if ((f & (F_ACTIVE | F_INACTIVE)) === F_ACTIVE && ((f & F_HALF) || slp)
          && MAIN.tileSolid[type[i]] && !MAIN.tileSolidTop[type[i]]
          && (slp || !SETS.BlocksWaterDrawingBehindSelf[type[i]])) {
          for (const [ox, oy] of [[0, 0], [1, 0], [-1, 0], [0, -1], [0, 1]]) {
            const gx = x + ox, gy = y + oy;
            if (gx < 0 || gy < 0 || gx >= world.w || gy >= world.h) continue;
            const k = gx * world.h + gy;
            if (!liquid[k]) continue;
            const fk = flags[k];
            const kind = (fk & F_SHIMMER) ? 3 : Math.max(0, ((fk >> F_LIQUID_SHIFT) & 3) - 1);
            const st = LIQ_TEX_STYLES[kind] || 0;
            need.add('liquid/' + st);
            need.add('liquid-slope/' + st);
            if (kind === 3) need.add('water/14');
          }
        }
      }
    }
    // 植物的精灵可能伸入相邻分块，边界两行也要准备贴图。
    for (let x = cx * CHUNK; x < cx * CHUNK + w; x++) {
      for (const y of [cy * CHUNK - 1, cy * CHUNK + h]) {
        if (y >= 0 && y < world.h) {
          const i = x * world.h + y;
          if ((flags[i] & F_ACTIVE) && WATER_PLANTS.has(type[i])) need.add('tiles/' + type[i]);
        }
      }
    }
    return [...need];
  }

  // 可见区域共用的光照网格（Codex 评审 ROI ④）：每个分块各算一遍的话，3×3 个 64 块各带 24 格 halo
  // 要扫 112,896 格；整屏一张只要 57,600 格（少 49%）。更要紧的是相邻块用同一份光，
  // 不会因为 halo 边界衰减不同而在接缝上出现亮度跳变。
  const MAX_FIELD_CELLS = 250000;
  const FIELD_BLOCK = 192;   // 一块 192×192 格（12×12 个分块），够盖住 1440×900 的一屏
  const FIELD_KEEP = 8;      // 保留最近用过的 8 块（平移时相邻块直接命中，不用重算）
  const fields = new Map();  // key = "bx,by" → 光照网格
  const fieldStats = { computes: 0, cells: 0, hits: 0, misses: 0 };
  function bumpLight() { fields.clear(); }
  // 两种取窗策略，同一个 LRU：
  //
  // ① fieldChunk —— 地形分块（64 格一块）。块固定 192 格、起点按 192 量化、四周多带 96 格余量。
  //    分块每前进 64 格就换一块，只有和块网格对齐才能命中；之前把这里也按 48 格量化，
  //    结果拖动时地形 5×/3× 命中率掉到 0/34、0/93（Codex 实测），块要重算 192×192 格。
  // ② fieldCover —— 背景整屏（5× 一屏约 290×170 格）。块边长按请求撑开（+两侧 96 格），
  //    起点 48 格量化；用 192 固定块时 290 格宽的请求盖不满，视口边缘会留一条没压暗的亮带。
  function fieldChunk(x0, y0, w, h) {
    const m = 48, B = FIELD_BLOCK;
    const bx = Math.max(0, Math.floor((x0 + w / 2 - m) / B));
    const by = Math.max(0, Math.floor((y0 + h / 2 - m) / B));
    const rx = bx * B, ry = by * B;
    const rw = Math.min(world.w - rx, B + m * 2), rh = Math.min(world.h - ry, B + m * 2);
    return { key: 'c' + B + ':' + bx + ',' + by, rx, ry, rw, rh };
  }
  function fieldCover(x0, y0, w, h) {
    const m = 48, STEP = 48;
    const Bw = Math.max(FIELD_BLOCK, Math.ceil(w) + m * 2);
    const Bh = Math.max(FIELD_BLOCK, Math.ceil(h) + m * 2);
    if (Bw * Bh > MAX_FIELD_CELLS) return null;
    // 起点按 48 格量化：块一定盖住请求（余量 m），平移不到 48 格时 key 不变 —— 直接命中缓存。
    const rx = Math.max(0, Math.min(world.w - Bw, Math.floor((x0 - STEP / 2) / STEP) * STEP));
    const ry = Math.max(0, Math.min(world.h - Bh, Math.floor((y0 - STEP / 2) / STEP) * STEP));
    const rw = Math.min(world.w - rx, Bw), rh = Math.min(world.h - ry, Bh);
    return { key: 'v' + Bw + 'x' + Bh + ':' + rx + ',' + ry, rx, ry, rw, rh };
  }
  function fieldGet(b) {
    if (!b) return null;                                // 请求太大，回退到按块算/固定压暗
    const got = fields.get(b.key);
    if (got) {
      fieldStats.hits++;
      fields.delete(b.key); fields.set(b.key, got);   // LRU 提到队尾
      return got;
    }
    fieldStats.misses++; fieldStats.computes++;
    const lm = lighting.compute(b.rx, b.ry, b.rw, b.rh);
    fieldStats.cells += b.rw * b.rh;
    lastLightMs = Math.round(lm.ms);
    // px 必须一起缓存：动画方块要按「每个光源颜色」逐通道调色（火把/岩浆是带色的），
    // 只留 cell（亮度）会把它们刷成灰的。288×288 格 ≈ 324 KB，FIELD_KEEP=8 约 2.6 MB。
    const f = { x0: b.rx, y0: b.ry, w: b.rw, h: b.rh, cell: lm.cell, px: lm.px, cw: lm.cw, chh: lm.chh, canvas: lm.canvas, rawCanvas: lm.rawCanvas };
    fields.set(b.key, f);
    while (fields.size > FIELD_KEEP) fields.delete(fields.keys().next().value);
    return f;
  }
  function lightFieldFor(x0, y0, w, h) { return fieldGet(fieldChunk(x0, y0, w, h)); }
  function lightFieldCover(x0, y0, w, h) { return fieldGet(fieldCover(x0, y0, w, h)); }

  const MAX_BUILD_CHUNKS = 40;   // 一屏最多建 40 块（≈ 320×320 格），再远就没意义

  // 碎石堆（185/186/187）与它们的「回声」版本（647/648/649/650/706）在客户端
  // GetTileDrawData 里有额外偏移（TileDrawing.cs:5228-5290）：
  //   tileTop = 2；185/649 把 frameX 按 1908 分段、187/648 按 1890 分段，
  //   段号 n 要 addFrX -= 段宽*n、addFrY += 18/36*n。
  // 世界文件里 187 的 frameX 常见 2754/2772/2790（n=1），不折回来就会取到图集里
  // 另一组堆的右半截 —— 也就是「2×3 的堆显示成 3 个 1×2 的右部分」。
  function pileAdjust(t, fx, fy) {
    let top = 0, ax = 0, ay = 0, n;
    switch (t) {
      case 185:
        top = 2;
        if (fy === 18) { n = Math.floor(fx / 1908); ax = -1908 * n; ay = 18 * n; }
        break;
      case 187:
      case 648:
        top = 2;
        n = Math.floor(fx / 1890); ax = -1890 * n; ay = 36 * n;
        break;
      case 649:
        top = 2;
        n = Math.floor(fx / 1908); ax = -1908 * n; ay = 18 * n;
        break;
      case 597:
      case 186:
      case 647:
      case 650:
      case 706:
        top = 2;
        break;
      default:
        break;
    }
    return { top, ax, ay };
  }

  async function build(cx, cy, inspectLiquids = false) {
    const x0 = cx * CHUNK, y0 = cy * CHUNK;
    const w = Math.min(CHUNK, world.w - x0), h = Math.min(CHUNK, world.h - y0);
    if (w <= 0 || h <= 0) return null;
    const t0 = performance.now();
    const T = { load: 0, tree: 0, wall: 0, tile: 0, liq: 0, lig: 0 };
    let tm = performance.now();
    const needs = collectNeeds(cx, cy, w, h);
    const chunkKey = cx + ',' + cy;
    if (!inspectLiquids) for (const k of needs) addSheetUser(k, chunkKey);
    await Promise.all(needs.map((k) => {
      const [kind, id] = k.split('/');
      return requestSheet(kind, Number(id));
    }));
    T.load += performance.now() - tm; tm = performance.now();
    const c = document.createElement('canvas');
    c.width = w * TILE; c.height = h * TILE;
    const back = c.getContext('2d');
    back.imageSmoothingEnabled = false;
    let g = back;
    const flames = torchAtlas && !inspectLiquids ? sheet('flames', 0) : null;
    const torches = [];
    const animatedTiles = [], pylons = [];
    const crystalSheet = !inspectLiquids ? sheet('extra', 181) : null;
    const campfireSheet = campfireGlow && !inspectLiquids ? sheet('flames', 15) : null;
    const dustBuckets = dustAnimation && !inspectLiquids ? [] : null;
    // 调试时用相同源框与 alpha 画两张透明掩码。常规烘焙不分配这些画布。
    function newMask() {
      const mask = document.createElement('canvas');
      mask.width = c.width; mask.height = c.height;
      const ctx = mask.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      return ctx;
    }
    const solid = !inspectLiquids && fallPlan?.blocks.has(chunkKey) ? newMask() : null;
    const behindMask = inspectLiquids ? newMask() : null;
    const normalMask = inspectLiquids ? newMask() : null;

    const { type, wall, flags, aux, waux, coat } = world.tiles;
    // 发光涂层（fullbright）不能进光场：进光场会把背后的墙一起点亮。
    // 这里把「原色贴图 + 位置」记下来，叠完光照之后再原样重画一遍（就这一格不暗）。
    const replayBack = [], replaySolid = [];
    let fbReplay = replayBack;
    // 相邻格查询：半砖拼接与液体遮挡都要看邻居（越界当空气）。放在 build 作用域里，避免每格创建闭包。
  const nbAt = (gx, gy) => {
    if (gx < 0 || gy < 0 || gx >= world.w || gy >= world.h) return null;
    const k = gx * world.h + gy;
    return { k, f: flags[k], t: renderType(gx, gy, k) };
  };
  const wallFrames = world.tiles;
  // 液体「藏在方块背后」的图层（TileDrawing.cs:3856-4182 DrawTile_LiquidBehindTile）：
  // 斜坡/半砖这种不完整方块，客户端会**先在方块位置**把水按斜坡形状裁好画上去（LiquidSlope 图集），
  // 再让方块盖住。少了这一层，水在斜坡边上就是一块直角矩形，看起来像「水漫到了斜坡上」。
  const liqArr = world.tiles.liquid;
    const LIQ_PAD = 12;
    const liqList = computeLiquid(world, x0 - LIQ_PAD, y0 - LIQ_PAD, w + LIQ_PAD * 2, h + LIQ_PAD * 2)
      .filter((L) => L.x >= x0 && L.x < x0 + w && L.y >= y0 && L.y < y0 + h);
   const ordinaryByCell = new Map(liqList.map(L => [L.x * world.h + L.y, L]));
   const shimmerPartial = [];
   const litBehindWater = [], litBehindSolidWater = [];
   function wallOverlapsWater(x, y) {
     // 墙精灵 32px，以所在格居中，可能覆盖相邻格的水。保留这些格的原有墙/背水顺序。
     for (let gx = Math.max(x0, x - 1); gx <= Math.min(x0 + w - 1, x + 1); gx++) {
       for (let gy = Math.max(y0, y - 1); gy <= Math.min(y0 + h - 1, y + 1); gy++) {
         if (wall[gx * world.h + gy]) return true;
       }
     }
     return false;
   }
   function removeOrdinary(patch, L, dx, dy) {
     const img = sheet('water', waterStyle(L.type));
     const x = (L.x - x0) * TILE + L.ox - dx, y = (L.y - y0) * TILE + L.oy - dy;
     patch.globalCompositeOperation = 'destination-out';
     if (img) {
       const sx = Math.max(0, Math.min(L.sx, img.width - L.sw));
       const sy = Math.max(0, Math.min(L.isSurface ? 1280 : L.sy + animPhase * 80, img.height - L.sh));
       patch.drawImage(img, sx, sy, L.sw, L.sh, x, y, L.sw, L.sh);
     } else {
       patch.fillStyle = '#fff';
       patch.fillRect(x, y, L.sw, L.sh);
     }
     patch.globalCompositeOperation = 'source-over';
   }
  let behindPatch;
  const LIQ_STYLES = [0, 1, 11, 14];   // 液种 0 水 / 1 岩浆 / 2 蜂蜜 / 3 微光 → 贴图编号
  const liquidCell = (gx, gy) => {
    if (gx < 0 || gy < 0 || gx >= world.w || gy >= world.h) return null;
    const k = gx * world.h + gy;
    if (type[k] === 379) return null;             // :3867 邻居是 379 号时忽略
    const lv = liqArr[k];
    if (!lv) return null;
    const kind = (flags[k] & F_SHIMMER) ? 3 : Math.max(0, ((flags[k] >> F_LIQUID_SHIFT) & 3) - 1);
    return { lv, style: LIQ_STYLES[kind] };
  };
  const solidAt = (gx, gy) => {
    if (gx < 0 || gy < 0 || gx >= world.w || gy >= world.h) return false;
    const k = gx * world.h + gy, f = flags[k], t = type[k];
    const slope = world.tiles.slope ? world.tiles.slope[k] : ((f >> F_SLOPE_SHIFT) & 3);
    // TileDrawing.cs:4141/4145 查 WorldGen.SolidTile（:70678–70696），要求完整实心格。
    return (f & (F_ACTIVE | F_INACTIVE | F_HALF)) === F_ACTIVE
      && !slope && MAIN.tileSolid[t] && !MAIN.tileSolidTop[t];
  };
  const wetContacts = [];
  const fullLiquidAt = (x, y) => x >= 0 && y >= 0 && x < world.w && y < world.h
    && liqArr[x * world.h + y] > 240 && !solidAt(x, y);
  function wetContactEdges(x, y, ownLiquid, half, slope) {
    const left = fullLiquidAt(x - 1, y), right = fullLiquidAt(x + 1, y);
    const up = fullLiquidAt(x, y - 1), down = fullLiquidAt(x, y + 1);
    const open = ownLiquid > 240 || (left && slope !== 1 && slope !== 3) || (right && slope !== 2 && slope !== 4);
    const top = up || (open && (half || slope === 1 || slope === 2));
    const bottom = down || (open && (slope === 3 || slope === 4));
    return left || right || top || bottom ? { left, right, top, bottom } : null;
  }

  function drawLiquidBehind(x, y, i, f, t, slopeVal) {
    if (f & F_INACTIVE) return;
    // 平台即使锤成斜坡，也只由普通液体层透画（TileDrawing.cs:3890；
    // LiquidRenderer.cs:198 → WorldGen.cs:70551）。这里仍要跳过。
    if (MAIN.tileSolidTop[t] || !MAIN.tileSolid[t]) return;
    if (!slopeVal && SETS.BlocksWaterDrawingBehindSelf[t]) return;
    const half = (f & F_HALF) !== 0;
    const ownLv = liqArr[i];
    // TileDrawing.cs:3890，半砖溢流口由 WaterfallManager 负责。
    if (falls && half && waterfallSourceAt(world, x, y)) return;
    if (t === 379 && ownLv > 0) return;          // :3904
    const right = liquidCell(x + 1, y), left = liquidCell(x - 1, y);
    const up = liquidCell(x, y - 1), down = liquidCell(x, y + 1);
    let flag = false, flag2 = false, flag3 = false, flag4 = false, flag5 = false;
    let num9 = 0, style = -1;
    const pick = (c) => { if (c.style || style < 0) style = c.style; };
    // 546 有独立的液体矩形分支（TileDrawing.cs:3908–3932）。
    const ownOnly = t === 546 && ownLv > 0;
    // 半砖才需要 160 液量门槛，斜坡中有液即可参与（TileDrawing.cs:3933）。
    if (ownOnly || (ownLv > 0 && (!half || ownLv > 160))) {
      flag5 = true;
      const okind = (f & F_SHIMMER) ? 3 : Math.max(0, ((f >> F_LIQUID_SHIFT) & 3) - 1);
      style = LIQ_STYLES[okind];
      num9 = ownLv;
    }
    if (ownOnly) {
      flag = flag2 = flag4 = true;
    } else {
      if (left && slopeVal !== 1 && slopeVal !== 3) { flag = true; pick(left); num9 = Math.max(num9, left.lv); }
      if (right && slopeVal !== 2 && slopeVal !== 4) { flag2 = true; pick(right); num9 = Math.max(num9, right.lv); }
      if (up && slopeVal !== 3 && slopeVal !== 4) { flag3 = true; pick(up); }
      if (down && slopeVal !== 1 && slopeVal !== 2) { if (down.lv > 240) flag4 = true; pick(down); }
    }
    if (!flag && !flag2 && !flag3 && !flag4 && !flag5) return;
    if (style < 0) style = 0;
    if (flag4 && (flag || flag2)) { flag = true; flag2 = true; }

    let vx = x * TILE, vy = y * TILE;
    let rx = 0, ry = 4, rw = 16, rh = 16;
    if ((!flag3 || !(flag || flag2)) && !(flag4 && flag3)) {
      if (flag3) {
        rx = 0; ry = 4; rw = 16; rh = 4;
        if ((f & F_HALF) || slopeVal) rh = 12;                 // :4073
      } else if (flag4 && !flag && !flag2) {
        vy += 12;                                              // :4080
        rh = 4;                                                // :4081
      } else {
        const n13 = (256 - num9) / 32;                         // :4085
        let y4 = 4;
        if (!up) y4 = 0;                                       // :4087，调用者只传半砖或斜坡
        const n14 = Math.trunc(n13) * 2;
        if (slopeVal) { vy += n14; ry = n14; rh = 16 - n14; }
        else if ((flag && flag2) || (f & F_HALF)) { vy += n14; ry = y4; rh = 16 - n14; }
        else if (flag) { vy += n14; ry = y4; rw = 4; rh = 16 - n14; }
        else { vx += 12; vy += n14; ry = y4; rw = 4; rh = 16 - n14; }
      }
    }

    let a = 0.5;                                               // :4115
    if (style === 1) a = 1;                                    // 默认玩家 lavaOpacity
    if (style === 11) a = Math.max(a * 1.7, 1);                 // 蜂蜜不透明
    if (y <= world.worldSurface || a > 1) {
      a = 1;
      const wl = wall[i];
      if (wl === 21) a = 0.9;
      else if (wl > 0) a = 0.6;
    }
    if ((f & F_HALF) && up && wall[i] > 0) a = 0;              // :4137
    if (slopeVal === 4 && !left && !solidAt(x - 1, y)) a = 0;  // :4141
    if (slopeVal === 3 && !right && !solidAt(x + 1, y)) a = 0; // :4145
    const kind = LIQ_STYLES.indexOf(style);
    const normal = ordinaryByCell.get(i);
    const overlaps = normal?.type === kind;
    // 两套图集都描述同一片池子。贴着满液时只使用普通液体的色权，保留背水的轮廓。
    // 孤立的背水、不同液种交界仍使用 TileDrawing 的原始透明度与地下渐隐。
    const joined = (ownLv > 240 && waterStyle((f & F_SHIMMER) ? 3 : Math.max(0, ((f >> F_LIQUID_SHIFT) & 3) - 1)) === style)
      || (flag && left?.style === style && left.lv > 240)
      || (flag2 && right?.style === style && right.lv > 240)
      || (flag3 && up?.style === style && up.lv > 240)
      || (flag4 && down?.style === style && down.lv > 240);
    if (a <= 0 || rh <= 0 || rw <= 0) return;
    if (joined) a = DEFAULT_OPACITY[kind];

    const slopeMode = slopeVal !== 0;
    const img = slopeMode ? sheet('liquid-slope', style) : sheet('liquid', style);
    if (!img) return;
    if (slopeMode) rx += 18 * (slopeVal - 1);                   // :4544
    rw = Math.min(rw, img.width - rx);
    rh = Math.min(rh, y * TILE + TILE - vy);
    if (rx < 0 || ry < 0 || ry >= img.height || rw <= 0 || rh <= 0) return;
    const inside = Math.min(rh, img.height - ry);
    const fadeTop = !joined && half && up && y > world.worldSurface;
    let source = img;
    if (inside < rh || fadeTop || overlaps) {
      if (!behindPatch) {
        const patch = document.createElement('canvas');
        patch.width = patch.height = TILE;
        behindPatch = patch.getContext('2d');
        behindPatch.imageSmoothingEnabled = false;
      }
      const patch = behindPatch;
      patch.globalAlpha = 1;
      patch.clearRect(0, 0, TILE, TILE);
      patch.drawImage(img, rx, ry, rw, inside, 0, 0, rw, inside);
      // TileBatch.cs:199 用 PointClamp。原版源框有时读过图集底边，要重复末行而非剪掉目标像素。
      if (inside < rh) patch.drawImage(img, rx, img.height - 1, rw, 1, 0, inside, rw, rh - inside);
      if (fadeTop) {
        // TileDrawing.cs:4153–4157：地下半砖上方有水时，背水四边形的上沿透明。
        const grad = patch.createLinearGradient(0, 0, 0, rh);
        grad.addColorStop(0, 'transparent');
        grad.addColorStop(1, '#fff');
        patch.globalCompositeOperation = 'destination-in';
        patch.fillStyle = grad;
        patch.fillRect(0, 0, rw, rh);
        patch.globalCompositeOperation = 'source-over';
      }
      if (overlaps) removeOrdinary(patch, normal, vx - x0 * TILE, vy - y0 * TILE);
      source = patch.canvas;
      rx = ry = 0;
    }
    if (kind === 3 && joined && !inspectLiquids && shimmerEnabled && prepareShimmer(sheet('water', 14))) {
      const ox = vx - x * TILE, oy = vy - y * TILE;
      const height = half ? Math.min(rh, 8 - oy) : rh;
      if (height > 0) {
        const mask = shimmerContext(rw, height);
        mask.drawImage(source, rx, ry, rw, height, 0, 0, rw, height);
        shimmerPartial.push({ x, y, ox, oy, mask: mask.canvas, alpha: a });
      }
      return;
    }
    // 连池开口：无墙（或墙已在独立画布）时可以在光照后从实体下面补绘，保留实体精灵的透明边。
    if (lighting.enabled && !inspectLiquids && kind === 0 && joined && (g === solid || !wallOverlapsWater(x, y))) {
      if (source === behindPatch?.canvas) {
        const copy = shimmerContext(rw, rh);
        copy.drawImage(source, 0, 0);
        source = copy.canvas;
      }
      const batch = g === solid ? litBehindSolidWater : litBehindWater;
      batch.push({ x, y, type: 0, image: source, sx: rx, drawSy: ry, sw: rw, sh: rh,
        ox: vx - x * TILE, oy: vy - y * TILE, opacity: 1 });
      return;
    }
    g.globalAlpha = a;
    g.drawImage(source, rx, ry, rw, rh, vx - x0 * TILE, vy - y0 * TILE, rw, rh);
    g.globalAlpha = 1;
    if (behindMask) {
      behindMask.globalAlpha = a;
      behindMask.drawImage(source, rx, ry, rw, rh, vx - x0 * TILE, vy - y0 * TILE, rw, rh);
    }
  }
    // 先画墙（和客户端一致：先墙后方块，方块是 16×16 不透明）
    for (let x = x0; x < x0 + w; x++) {
      for (let y = y0; y < y0 + h; y++) {
        const i = x * world.h + y;
        const wl = wall[i];
        if (!wl) continue;
        // 回声涂层（echo）：客户端默认不画（WallDrawing.cs:261 / TileDrawing.cs:1431-1452），
        // 只有开了「回声视野」才显示——我们给个开关，默认与游戏一致隐藏。
        if (!showEcho && coat && (coat[i] & COAT_INVISIBLE_WALL)) continue;
        const img = sheet('walls', wl);
        const dxx = (x - x0) * TILE - 8, dyy = (y - y0) * TILE - 8;
        if (!img) { // 缺贴图时用平均色兜底，避免整片黑洞
          g.fillStyle = WALL_COLORS[wl] || '#2a2a2e';
          g.globalAlpha = 0.85;
          g.fillRect((x - x0) * TILE, (y - y0) * TILE, TILE, TILE);
          g.globalAlpha = 1;
          continue;
        }
        // 墙帧现算（Framing.WallFrame 的移植）：源坐标已经是图集像素
        const wf = wallFraming.source(x, y, showEcho);
        let sx = wf ? wf.sx : 0, sy = wf ? wf.sy : 0;
        if (sx + 32 > img.width) sx = 0;
        if (sy + 32 > img.height) sy = 0;
        const p = waux ? waux[i] : 0;
        const dx = dxx, dy = dyy;
        const pic = p ? tinted(img, sx, sy, 32, 32, p, true) : img;
        g.drawImage(pic, sx, sy, 32, 32, dx, dy, 32, 32);
        if (coat && (coat[i] & COAT_FULLBRIGHT_WALL)) {
          fbReplay.push({ pic, sx, sy, sw: 32, sh: 32, dx, dy, dw: 32, dh: 32, alpha: 1 });
        }
      }
    }
    T.wall += performance.now() - tm; tm = performance.now();
    // 背水层（斜坡/半砖）画在方块背后，普通液体层不会把这些格子当水面。
    // 单独记一份「自带液体且上方没有液体」的格子，给波浪层补高光（m19082）。
    const behindWaves = [];
    // 再画方块
    for (let x = x0; x < x0 + w; x++) {
      for (let y = y0; y < y0 + h; y++) {
        const i = x * world.h + y;
        const f = flags[i];
        if (!(f & F_ACTIVE)) continue;
        if (!showEcho && coat && (coat[i] & COAT_INVISIBLE_BLOCK)) continue;
        const t = renderType(x, y, i);
        if (WATER_PLANTS.has(t)) continue; // 下一层按精灵的像素锚点统一绘制。
        const solidTile = solid && solidDrawLayer(t);
        g = solidTile ? solid : back;
        fbReplay = solidTile ? replaySolid : replayBack;
        if (dustBuckets && (t === 4 || t === 12 || t === 215) && !(f & F_INACTIVE)
          && (t !== 4 || !world.tiles.liquid[i])) {
          // 每个 8×8 局部区、每种粒子保留一个发射源，避免高密度场景扫描整块。
          const lane = t === 4 ? 0 : t === 12 ? 1 : 2;
          const slot = (((x - x0) >> 3) * 8 + ((y - y0) >> 3)) * 3 + lane;
          if (!dustBuckets[slot]) {
            const fx = torchFrames?.stored?.[i] ? torchFrames.x[i] : 0;
            const fy = torchFrames?.stored?.[i] ? torchFrames.y[i] : 0;
            const source = tileDustEmitter(t, fx, fy, x, y);
            if (source) dustBuckets[slot] = source;
          }
        }
        if (flames && t === 4 && torchAt(i)) {
          const fx = torchFrames?.stored?.[i] ? torchFrames.x[i] : 0;
          const fy = torchFrames?.stored?.[i] ? torchFrames.y[i] : 0;
          if (fy >= 0 && fx + 20 <= flames.width && fy + 20 <= flames.height) {
            // TileDrawing.cs:4729–4736：火焰以 20px 帧居中挂靠，上面是完整实心格时下移 4px。
            const up = i - 1, uf = flags[up], ut = type[up];
            const us = world.tiles.slope ? world.tiles.slope[up] : ((uf >> F_SLOPE_SHIFT) & 3);
            const ceiling = y > 0 && (uf & (F_ACTIVE | F_INACTIVE | F_HALF)) === F_ACTIVE
              && !us && MAIN.tileSolid[ut] && !MAIN.tileSolidTop[ut];
            torches.push({ x, y, top: ceiling ? 4 : 0, seed: torchSeed(x, y), atlas: torchAtlas(flames, fx, fy) });
          }
        }
        const img = sheet('tiles', t);
        if (!img) { // 缺贴图：用平均色方块兜底
          g.fillStyle = TILE_COLORS[t] || '#3a3a40';
          g.globalAlpha = (f & F_INACTIVE) ? 0.55 : 1;
          g.fillRect((x - x0) * TILE, (y - y0) * TILE, TILE, TILE);
          g.globalAlpha = 1;
          continue;
        }
        const src = framing.source(x, y);
        if (t === 597 && crystalSheet && x + 1 < world.w && y + 1 < world.h) {
          const style = pylonStyle(src.fx, src.fy), middle = i + world.h + 1;
          if (style >= 0 && (flags[middle] & F_ACTIVE) && type[middle] === 597
            && (showEcho || !(coat?.[middle] & COAT_INVISIBLE_BLOCK))) {
            pylons.push({ x, y, style, fullbright: Boolean(coat?.[middle] & COAT_FULLBRIGHT_BLOCK), sprite: null });
          }
        }
        let sx = src.fx, sy = src.fy;
        const adj = pileAdjust(t, sx, sy);
        sx += adj.ax; sy += adj.ay;
        if (sx < 0 || sx + 16 > img.width) sx = 0;
        if (sy < 0 || sy + 16 > img.height) sy = 0;
        const dx = (x - x0) * TILE, dy = (y - y0) * TILE + adj.top;
        const dim = (f & F_INACTIVE) ? 0.55 : 1;
        const p = aux[i];
        if (hasTileAnimation(t)) {
          const spec = tileAnimationSource(t, src.fx, src.fy, x, y);
          if (spec.sx >= 0 && spec.sy >= 0 && spec.sx + 16 <= img.width && spec.sy + spec.height <= img.height) {
            const fullbright = !!(coat?.[i] & COAT_FULLBRIGHT_BLOCK);
            if (tileAtlas && !inspectLiquids && spec.count > 1 && tileAnimationFits(spec, img)) {
              const glow = t === 215 && campfireSheet ? campfireGlow(campfireSheet, src.fx, src.fy) : null;
              animatedTiles.push({ type: t, x, y, spec, img, paint: p, dim, fullbright, glow });
            } else {
              const pic = p ? tinted(img, spec.sx, spec.sy, 16, spec.height, p, false, tileSpecialSettings(t, -1)) : img;
              const sx = pic === img ? spec.sx : 0, sy = pic === img ? spec.sy : 0;
              const r = { pic, sx, sy, sw: 16, sh: spec.height, dx, dy: (y - y0) * TILE + spec.top,
                dw: 16, dh: spec.height, alpha: dim, flip: spec.flip };
              blitPlant(r);
              if (fullbright) fbReplay.push(r);
            }
            continue;
          }
        }
        if (tileAtlas && !inspectLiquids) {
          const kind = windKind(i, y);
          if (kind && img.width >= sx + 16 && img.height >= sy + 16) {
            let depth = 0, anchoredBelow = false;
            if (kind === 2) {
              while (depth < WIND_VINE_DEPTH && y > depth && windKind(i - depth - 1, y - depth - 1) === 2) depth++;
              anchoredBelow = y + 1 < world.h && (flags[i + 1] & F_ACTIVE)
                && isWindVine(type[i + 1]) && windKind(i + 1, y + 1) !== 2;
            }
            const spec = { frames: [sx, sy], height: 16, top: adj.top, flip: false, count: 1, offset: 0 };
            animatedTiles.push({ type: t, x, y, spec, img, paint: p, dim,
              fullbright: Boolean(coat?.[i] & COAT_FULLBRIGHT_BLOCK), wind: { kind, depth, anchoredBelow } });
            continue;
          }
        }
        // 矿车轨道（314）：.wld 里 frameX/frameY 存的是**帧号 0..39**，不是像素坐标。
        // vanilla 会画背/前两层 + 加速器 4 帧动画 + 两端装饰（TileDrawing.cs:3818）。
        if (t === 314) {
          const anim = minecartAnim();
          // framing 的 FI 分支会把 -1 夹成 0（防 drawImage 负坐标），这里必须读原始存盘值：
          // frameY === -1 才表示「只有一层轨道」。
          const FR = world.frames || world.tiles.frames;
          const front = FR.stored[i] ? FR.x[i] : 0;
          const back = FR.stored[i] ? FR.y[i] : -1;
          // TileDrawing.cs:3821-3823：前/后层各自套 Minecart.TrackColors 算出的漆色，
          // 一段连续轨道才不会在本格断色（光用本格的漆会一格一色）。
          const mc = trackColors(world, i);
          const put = (fid, px, py, paint, animFrame = 0) => {
            const s2 = minecartSource(fid, animFrame);
            if (!s2) return;
            const pic = paint ? tinted(img, s2.sx, s2.sy, 16, 16, paint, false, tileSpecialSettings(314, -1)) : null;
            g.globalAlpha = dim;
            if (pic) g.drawImage(pic, 0, 0, 16, 16, px, py, 16, 16);
            else g.drawImage(img, s2.sx, s2.sy, 16, 16, px, py, 16, 16);
            if (coat && (coat[i] & COAT_FULLBRIGHT_BLOCK)) {
              fbReplay.push({ pic: pic || img, sx: pic ? 0 : s2.sx, sy: pic ? 0 : s2.sy, sw: 16, sh: 16, dx: px, dy: py, dw: 16, dh: 16, alpha: dim });
            }
          };
          if (back >= 0) put(back, dx, dy, mc.back);
          put(front, dx, dy, mc.front, anim);
          if (minecartLeftDecoration(back)) put(36, dx, dy + TILE, mc.back);
          if (minecartLeftDecoration(front)) put(36, dx, dy + TILE, mc.front);
          // 右装饰的背面层带加速器动画（TileDrawing.cs:3840 传 Main.tileFrame[314]），
          // 正面层固定第 0 帧（:3844），左右不对称是原版行为。
          if (minecartRightDecoration(back)) put(37, dx, dy + TILE, mc.back, anim);
          if (minecartRightDecoration(front)) put(37, dx, dy + TILE, mc.front);
          // 端点缓冲画在轨道上方一格（TileDrawing.cs:3846-3853）：39 普通、38 弹力。
          const bumper = minecartBumper(front);
          if (bumper) put(bumper, dx, dy - TILE, mc.front);
          g.globalAlpha = 1;
          continue;
        }
        // 树干/树枝/树冠这些「树」方块：客户端用 20×20 的精灵，并按生物群系整块偏移 176px
        // （TileDrawing.cs:4696-4703 tileWidth=20、tileFrameX += 176*(treeBiome+1)；
        //   :1017 绘制位置左移 (20-16)/2=2）。之前按普通 16×16 取，森林以外的树全部取错图。
        if (TREE_TYPES.has(t)) {
          const b = treeBiomeAt(world, x, y, sx, sy);
          let tsx = sx + 176 * (b + 1), tsy = sy;
          if (tsx + 20 > img.width || tsy + 20 > img.height) { tsx = sx; tsy = sy; }
          g.globalAlpha = dim;
          if (p) {
            const st = tileSpecialSettings(t, -1);
            const pic = tinted(img, tsx, tsy, 20, 20, p, false, st);
            g.drawImage(pic, 0, 0, 20, 20, dx - 2, dy, 20, 20);
          } else {
            g.drawImage(img, tsx, tsy, 20, 20, dx - 2, dy, 20, 20);
          }
          if (coat && (coat[i] & COAT_FULLBRIGHT_BLOCK)) {
            fbReplay.push({ pic: img, sx: tsx, sy: tsy, sw: 20, sh: 20, dx: dx - 2, dy, dw: 20, dh: 20, alpha: dim });
          }
          g.globalAlpha = 1;
          continue;
        }
        // 涂料：先把整个 16×16 格着色成一张小图，斜坡/半砖再从它上面切
        let srcImg = img, cx0 = sx, cy0 = sy;
        g.globalAlpha = dim;
        if (p) {
          // 原版烘焙只画 Color.White（TilePaintSystemV2.cs:34），负相漆的 RGB 由 shader 给，
          // 不能把 paintColor 的 alpha=150 当整体透明度（那会让背景透出来）。
          g.globalAlpha = dim;
          // 草皮/树干等类型上漆走「特判组」（hue/sat 门控）；其余类型返回 null → 普通槽位式。
          // 树干样式理论上是 GetTileDrawTexture 里的 treeStyle，这里传 -1 落到 WoodPurity 默认档。
          const st = tileSpecialSettings(t, -1);
          srcImg = tinted(img, sx, sy, 16, 16, p, false, st); cx0 = 0; cy0 = 0;
        }
        // 斜坡 1..4 存在 tiles.slope 里；flags 只有 2 bit，slope=4（右下）会被截成 0，
        // 之前读 flags 导致「右下斜坡画成整方块」，草皮/石头都看着像铺满了。
        const slope = world.tiles.slope ? world.tiles.slope[i] : ((f >> F_SLOPE_SHIFT) & 3);
        const nbHalf = (gx, gy) => { const c = nbAt(gx, gy); return !!c && (c.f & F_HALF) !== 0; };
        const nbSolid = (gx, gy) => {
          const c = nbAt(gx, gy);
          return !!c && (c.f & F_ACTIVE) !== 0 && SOLID.has(c.t) && (c.f & F_HALF) === 0;
        };
        // 图集上的「半砖补丁」是固定坐标（90/126/144/148/156, y=0/66），不带 frameX/frameY
        const blit = (bx, by, bw, bh, tx, ty) => {
          if (bw <= 0 || bh <= 0) return;
          if (bx < 0 || by < 0 || bx + bw > img.width || by + bh > img.height) return;
          if (p) {
            const st = tileSpecialSettings(t, -1);
            const pic = tinted(img, bx, by, bw, bh, p, false, st);
            g.drawImage(pic, 0, 0, bw, bh, tx, ty, bw, bh);
          } else {
            g.drawImage(img, bx, by, bw, bh, tx, ty, bw, bh);
          }
        };
        // 液体在方块背后：斜坡/半砖由客户端先按形状画水、再盖方块（TileDrawing.cs:3856）
        if (slope || (f & F_HALF)) drawLiquidBehind(x, y, i, f, type[i], slope);
        if ((slope || (f & F_HALF)) && liqArr[i] > 0 && x >= 0 && y > 0 && x < world.w && y < world.h) {
          const upI = x * world.h + y - 1;
          const upLiquid = liqArr[upI];
          const upSolid = (flags[upI] & F_ACTIVE) !== 0 && SOLID.has(type[upI]) && (flags[upI] & F_HALF) === 0;
          // 上方必须真的露空，否则水面在更上面那一格（那一格自己会画高光）。
          if (upLiquid === 0 && !upSolid && !(f & F_INACTIVE)) {
            const kind = (f & F_SHIMMER) ? 3 : Math.max(0, ((f >> F_LIQUID_SHIFT) & 3) - 1);
            behindWaves.push({ x, y, style: LIQ_STYLES[kind], half: (f & F_HALF) !== 0 });
          }
        }
        if (f & F_HALF) {
          // 半砖：源矩形是 (frameX, frameY, 16, 16-8)，即**上半** 8 行，再整体下移 8px
          // 画在格子下半（TileDrawing.cs:1016 rectangle、:1022 vector 的 +halfBrickHeight）。
          // 下方不是实心（或下方也是半砖）时，客户端只画 4px 薄板 + 图集 (144,66,16,4) 的一条边
          // （TileDrawing.cs:1655-1665）——不这么做，悬空半砖会看起来像一块整砖。
          if (nbSolid(x, y + 1)) {
            g.drawImage(srcImg, cx0, cy0, 16, 8, dx, dy + 8, 16, 8);
          } else {
            g.drawImage(srcImg, cx0, cy0, 16, 4, dx, dy + 8, 16, 4);
            // normalTilePosition 已下移 8px，底沿还要再下移 4px（TileDrawing.cs:1022、1664）。
            blit(144, 66, 16, 4, dx, dy + 12);
          }
        } else if (slope && (t === 421 || t === 422)) {
          // TileID.Sets.HasSlopeFrames（421/422）在客户端不切条，直接画整块（TileDrawing.cs:1319-1322）
          g.drawImage(srcImg, cx0, cy0, 16, 16, dx, dy, 16, 16);
        } else if (slope && !SETS.Platforms[t]) {
          // 实心斜坡按 2px 切条。平台的存档帧已有阶梯轮廓，由整图分支画出（TileDrawing.cs:1537–1565）。
          for (let i = 0; i < 8; i++) {
            let n16 = i * -2, n17 = 16 - i * 2, n18 = 16 - n17, n19;
            switch (slope) {
              case 1: n16 = 0; n19 = i * 2; n17 = 14 - i * 2; n18 = 0; break;
              case 2: n16 = 0; n19 = 16 - i * 2 - 2; n17 = 14 - i * 2; n18 = 0; break;
              case 3: n19 = i * 2; break;
              default: n19 = 16 - i * 2 - 2; break;
            }
            g.drawImage(srcImg, cx0 + n19, cy0 + n18, 2, n17, dx + n19, dy + i * 2 + n16, 2, n17);
          }
          const n20 = (slope <= 2) ? 14 : 0;
          g.drawImage(srcImg, cx0, cy0 + n20, 16, 2, dx, dy + n20, 16, 2);
        } else if (!PLATFORMS.has(t) && !NOT_REALLY_SOLID.has(t) && !IGNORE_HALF_BRICKS.has(t)
          && SOLID.has(t) && (nbHalf(x - 1, y) || nbHalf(x + 1, y))) {
          // 整砖紧贴半砖：客户端把整砖下半只画 8 行、上半整体让出被半砖切掉的角，
          // 再用图集 (144,0)/(126,0)/(90,0) 的小块补缝（TileDrawing.cs:1606-1649）。
          // 不这么做，整砖会盖住半砖上半的空隙——草皮最明显（绿边压到半砖上）。
          const hl = nbHalf(x - 1, y), hr = nbHalf(x + 1, y);
          blit(cx0, cy0 + 8, 16, 8, dx, dy + 8);
          if (hl && hr) {
            // 两侧都是半砖：顶上只补一块「桥」；上方同类型且不是下斜坡时用 (90,0)
            const up = nbAt(x, y - 1);
            const upSlope = up ? (world.tiles.slope ? world.tiles.slope[up.k] : ((up.f >> F_SLOPE_SHIFT) & 3)) : 0;
            const bridgeX = (up && (up.f & F_ACTIVE) !== 0 && up.t === t && upSlope !== 3 && upSlope !== 4) ? 90 : 126;
            blit(bridgeX, 0, 16, 8, dx, dy);
          } else if (hl) {
            const n8 = SMOOTH_HALF.has(t) ? 2 : 4;
            blit(cx0 + n8, cy0, 16 - n8, 16, dx + n8, dy);
            blit(144, 0, n8, 8, dx, dy);
            if (n8 === 2) blit(148, 0, 2, 2, dx, dy);
          } else {
            const n9 = SMOOTH_HALF.has(t) ? 2 : 4;
            blit(cx0, cy0, 16 - n9, 16, dx, dy);
            blit(144 + (16 - n9), 0, n9, 8, dx + 16 - n9, dy);
            if (n9 === 2) blit(156, 0, 2, 2, dx + 14, dy);
          }
        } else if (p) {
          g.drawImage(srcImg, dx, dy);
        } else {
          g.drawImage(img, sx, sy, 16, 16, dx, dy, 16, 16);
        }
        if (!(f & F_INACTIVE) && SOLID.has(t) && TILE_BLOCK_LIGHT[t] && !PLATFORMS.has(t) && !NOT_REALLY_SOLID.has(t)) {
          const cut = t === 421 || t === 422 ? 0 : slope;
          const half = Boolean(f & F_HALF);
          const edges = wetContactEdges(x, y, liqArr[i], half, cut);
          if (edges) wetContacts.push({ ...edges, half, slope: cut, img: srcImg, sx: cx0, sy: cy0,
            key: t + '/' + sx + '/' + sy + '/' + p, dx, dy });
        }
        if (coat && (coat[i] & COAT_FULLBRIGHT_BLOCK)) {
          fbReplay.push({ pic: srcImg, sx: cx0, sy: cy0, sw: 16, sh: 16, dx, dy, dw: 16, dh: 16, alpha: dim });
        }
        g.globalAlpha = 1;
      }
    }
    g = solid || back;
    if (wetContacts.length) {
      // 只垫贴着满液的 4px 实体边缘。先于普通液体，保留液体透明度和斜坡开口。
      g.save();
      g.globalCompositeOperation = 'destination-over';
      for (const { left, right, top, bottom, half, slope, img, sx, sy, key, dx, dy } of wetContacts) {
        const frame = contactFrame(img, sx, sy, key);
        if (!frame) continue;
        for (let col = 0; col < TILE; col += slope ? 2 : 4) {
          const step = slope === 2 || slope === 4 ? 14 - col : col;
          const y0 = half ? 8 : slope === 1 || slope === 2 ? step : 0;
          const y1 = !half && (slope === 3 || slope === 4) ? TILE - step : TILE;
          const width = slope ? 2 : 4;
          const put = (a, b) => g.drawImage(frame, col, a, width, b - a, dx + col, dy + a, width, b - a);
          if ((left && col < 4) || (right && col >= 12) || (top && bottom && y1 - y0 <= 8)) put(y0, y1);
          else {
            if (top) put(y0, Math.min(y0 + 4, y1));
            if (bottom) put(Math.max(y0, y1 - 4), y1);
          }
        }
      }
      g.restore();
    }
    T.tile += performance.now() - tm; tm = performance.now();
    // 植物位于实体方块之后、普通液体之前。扫描上一块/下一块的边缘，
    // 让跨块的睡莲、香蒲和高图格被各自目标分块裁剪，而不是被锚点分块切掉。
    g = back;
    fbReplay = replayBack;
    function drawPlant(x, y, t) {
      const i = x * world.h + y, f = flags[i];
      if (!showEcho && (coat?.[i] & COAT_INVISIBLE_BLOCK)) return;
      const img = sheet('tiles', t);
      if (!img) return;
      const { top, height, flip } = plantDrawData(world, x, y, i, t);
      const dy = (y - y0) * TILE + top;
      if (dy >= h * TILE || dy + height <= 0) return;
      const dx = (x - x0) * TILE;
      const { fx, fy } = framing.source(x, y);
      const sx = fx + TILE <= img.width ? fx : 0;
      const sy = fy + height <= img.height ? fy : 0;
      const pic = aux[i] ? tinted(img, sx, sy, TILE, height, aux[i], false, tileSpecialSettings(t, -1)) : img;
      const r = { pic, sx: pic === img ? sx : 0, sy: pic === img ? sy : 0,
        sw: TILE, sh: height, dx, dy, dw: TILE, dh: height, alpha: f & F_INACTIVE ? 0.55 : 1, flip };
      blitPlant(r);
      if (coat?.[i] & COAT_FULLBRIGHT_BLOCK) fbReplay.push(r);
    }
    const plantY0 = Math.max(0, y0 - 1), plantY1 = Math.min(world.h, y0 + h + 1);
    for (let x = x0; x < x0 + w; x++) {
      for (let y = plantY0; y < plantY1; y++) {
        const i = x * world.h + y, t = type[i];
        if (!(flags[i] & F_ACTIVE) || !WATER_PLANTS.has(t)) continue;
        const stem = t === 519 ? cattailSpan(world, x, y) : null;
        if (!stem) { drawPlant(x, y, t); continue; }
        const last = Math.min(plantY1 - 1, stem.root);
        for (let row = Math.max(plantY0, stem.top); row <= last; row++) drawPlant(x, row, t);
        y = last;
      }
    }
    function blitPlant(r) {
      g.save();
      g.globalAlpha = r.alpha;
      if (r.flip) { g.translate(2 * r.dx + r.dw, 0); g.scale(-1, 1); }
      g.drawImage(r.pic, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
      g.restore();
    }
    // 液体：忠实移植 LiquidRenderer 的 3×5 形状图集——每格算源矩形 + 格内偏移，
    // 直接用 water_<style>.png 画出「水面 / 边缘 / 拐角 / 瀑布」形状，而不是按液位填矩形。
    // 液体：多算一圈（LIQ_PAD 格）再把边界外的丢掉 —— 否则分块边缘的格子看不到邻块的液体，
    // 会被判成「有边」，画面上就是一条竖着的接缝。PAD 要 ≥ WATERFALL_LENGTH 最大值(10)+1。
    // 普通液体的形状在背水层之前已经算好。
    const shimmerTiles = [];
    const dynamicShimmer = shimmerEnabled && !inspectLiquids && liqList.some(L => L.type === 3)
      && prepareShimmer(sheet('water', 14));
    const still = [], flowing = [], flowingWater = [];
    for (const L of liqList) {
      if (dynamicShimmer && L.type === 3) continue;
      const image = sheet('water', waterStyle(L.type));
      if (liveLiquids && !inspectLiquids && hasLiquidMotion(L, image)) {
        const items = lighting.enabled && L.type === 0 ? flowingWater : flowing;
        items.push({ ...L, image });
      } else still.push(L);
    }
    const staticLiquids = still;
    const motion = createLiquidLayer(flowing, x0, y0);
    const waterMotion = createLiquidLayer(flowingWater, x0, y0);
    const litWater = [], litFrontWater = [];
    const foreground = (torchAtlas || tileAtlas || crystalSheet) && !inspectLiquids && staticLiquids.length
      ? animationForeground(staticLiquids, torches, animatedTiles, pylons, x0, y0, w, h) : null;
    g = solid || back;
    const surf = [];   // 水面格（给波浪高光用）
    const surfSeen = new Set();
    if (dynamicShimmer) {
      for (const L of liqList) if (L.type === 3) shimmerTiles.push({
        ...L, sx: Math.max(0, Math.min(L.sx, SHIMMER_STRIDE - L.sw)),
      });
    }
    for (const L of staticLiquids) {
      const target = foreground?.wetMask.has(L.x * world.h + L.y) ? foreground.ctx : g;
      const img = sheet('water', waterStyle(L.type));
      const alpha = Math.max(0, Math.min(1, L.opacity * (DEFAULT_OPACITY[L.type] ?? 0.6)));
      const dx = (L.x - x0) * TILE + L.ox;
      const dy = (L.y - y0) * TILE + L.oy;
      if (!img) {
        target.fillStyle = L.type === 1 ? 'rgba(232,96,24,0.95)' : L.type === 2 ? 'rgba(214,160,60,0.9)' : L.type === 3 ? 'rgba(180,120,230,0.85)' : 'rgba(46,92,214,0.7)';
        target.globalAlpha = alpha;
        target.fillRect(dx, dy, L.sw, L.sh);
        target.globalAlpha = 1;
        if (normalMask) {
          normalMask.globalAlpha = alpha;
          normalMask.fillStyle = target.fillStyle;
          normalMask.fillRect(dx, dy, L.sw, L.sh);
        }
        continue;
      }
      // 水面帧：客户端只把 Y 固定成 1280（不再加动画，LiquidRenderer.cs:638-641）；
      // 水体/边缘帧才 += frame*80（:644-649）。
      let sx = L.sx, sy = L.isSurface ? 1280 : L.sy + animPhase * 80;
      if (sx < 0) sx = 0;
      if (sy < 0) sy = 0;
      if (sx + L.sw > img.width) sx = Math.max(0, img.width - L.sw);
      if (sy + L.sh > img.height) sy = Math.max(0, img.height - L.sh);
      if (lighting.enabled && L.type === 0) {
        const items = target === foreground?.ctx ? litFrontWater : litWater;
        items.push({ ...L, image: img, sx, drawSy: sy });
      } else {
        target.globalAlpha = alpha;
        target.drawImage(img, sx, sy, L.sw, L.sh, dx, dy, L.sw, L.sh);
        target.globalAlpha = 1;
      }
      if (normalMask) {
        normalMask.globalAlpha = alpha;
        normalMask.drawImage(img, sx, sy, L.sw, L.sh, dx, dy, L.sw, L.sh);
      }
      if (L.isSurface && alpha > 0.08) {
        surfSeen.add(L.x * world.h + L.y);
        surf.push({ gx: L.x, gy: L.y, ox: L.ox, oy: L.oy, style: waterStyle(L.type), sw: L.sw, sh: L.sh, l: 255 });
      }
    }
    // 斜坡/半砖里的水画在方块背后，普通液体层不会给它 isSurface（m19082）。
    // 这里补一条水面高光：半砖的水面在格子顶部 8px，斜坡按整格算。
    for (const b of behindWaves) {
      const key = b.x * world.h + b.y;
      if (surfSeen.has(key)) continue;
      surf.push({ gx: b.x, gy: b.y, ox: 0, oy: 0, style: b.style, sw: 16, sh: b.half ? 8 : 16, l: 255 });
    }

    T.liq += performance.now() - tm; tm = performance.now();
    function bakeAnimatedTiles(light, ox, oy) {
      function rgbAt({ x, y, fullbright }) {
        if (fullbright || !light) return [255, 255, 255];
        const lx = x - ox, ly = y - oy;
        if (lx < 0 || ly < 0 || lx >= light.cw || ly >= light.chh) return [255, 255, 255];
        const c = ly * light.cw + lx, px = light.px;
        if (px && c * 4 + 2 < px.length) return [px[c * 4], px[c * 4 + 1], px[c * 4 + 2]];
        const gray = light.cell?.[c] ?? 255;
        return [gray, gray, gray];
      }
      for (const item of animatedTiles) {
        item.atlas = tileAtlas(item, rgbAt(item),
          (img, sx, sy, sw, sh, p) => tinted(img, sx, sy, sw, sh, p, false, tileSpecialSettings(item.type, -1)));
      }
      for (const pylon of pylons) pylon.sprite = pylonCrystal(crystalSheet, pylon.style, rgbAt(pylon));
    }
    // 光照：在整块上叠一层 multiply 遮罩（一格 1 采样，放大时插值成平滑渐变）
    if (lighting.enabled) {
      const lf = lightFieldFor(x0, y0, w, h);
      const lm = lf ? null : lighting.compute(x0, y0, w, h);
      const lc = lf ? lf.canvas : lm.canvas;
      const ox = lf ? lf.x0 : x0, oy = lf ? lf.y0 : y0;
      const cellW = lf ? lf.cw : lm.cw, cellH = lf ? lf.chh : lm.chh;
      const cell = lf ? lf.cell : lm.cell;
      if (!lf) lastLightMs = Math.round(lm.ms);
      bakeAnimatedTiles(lf || lm, ox, oy);
      const field = lf || lm;
      const waterLight = { canvas: field.rawCanvas || lc, sx: x0 - ox, sy: y0 - oy, w, h };
      if (motion) motion.light = { ...waterLight, canvas: lc };
      if (waterMotion) waterMotion.light = waterLight;
      if (dustBuckets) for (const d of dustBuckets) if (d?.kind === 12) {
        const c = (d.y - oy) * field.cw + d.x - ox;
        const px = field.px;
        d.shine = px ? Math.max(px[c * 4] ?? 0, px[c * 4 + 1] ?? 0, px[c * 4 + 2] ?? 0) : (field.cell[c] ?? 0);
      }
      // multiply 会把「没有像素」的空白处刷成不透明的白光，所以先留一份快照，
      // 叠完光照再用 destination-in 把透明像素恢复回来（天空/空气必须保持透出背景）。
      function applyLight(target, dx, dy) {
        const { canvas } = target;
        const snap = document.createElement('canvas');
        snap.width = canvas.width; snap.height = canvas.height;
        snap.getContext('2d').drawImage(canvas, 0, 0);
        target.save();
        target.resetTransform();
        target.imageSmoothingEnabled = true;
        target.globalCompositeOperation = 'multiply';
        target.drawImage(lc, x0 - ox, y0 - oy, w, h, -dx, -dy, w * TILE, h * TILE);
        target.globalCompositeOperation = 'destination-in';
        target.imageSmoothingEnabled = false;
        target.drawImage(snap, 0, 0);
        target.restore();
      }
      applyLight(back, 0, 0);
      if (solid) applyLight(solid, 0, 0);
      if (foreground) applyLight(foreground.ctx, foreground.dx, foreground.dy);
      // 发光涂层：叠完光照后把原色贴图重画一次（TileDrawing.cs:4414 / WallDrawing.cs:171 的做法：
      // 只把这一个图元的 tileLight 置白，不影响其它图层）。
      for (const [target, replay] of [[back, replayBack], [solid, replaySolid]]) {
        if (!target) continue;
        g = target;
        for (const r of replay) {
          if (r.flip) { blitPlant(r); continue; }
          g.globalAlpha = r.alpha;
          g.drawImage(r.pic, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
        }
        g.globalAlpha = 1;
      }
      // 静态水也从地形的 multiply 分出。透明水直接乘一张不透明光图会混入光图本身的颜色。
      function blitWater(items, target, behind = false) {
        const layer = createLiquidLayer(items, x0, y0);
        if (!layer) return;
        layer.light = waterLight;
        paintLiquidLayer(layer, 0, 0);
        if (behind) target.globalCompositeOperation = 'destination-over';
        // 前景 ctx 已经 translate(-dx, -dy)，这里和地形共用分块坐标。
        target.drawImage(layer.ctx.canvas, layer.dx, layer.dy);
        if (behind) target.globalCompositeOperation = 'source-over';
      }
      blitWater(litBehindWater, back, true);
      if (solid) blitWater(litBehindSolidWater, solid, true);
      blitWater(litWater, solid || back);
      if (foreground) blitWater(litFrontWater, foreground.ctx);
      // 水面格记下这一格的亮度（0..255），波浪高光按它调强弱
      for (const s of surf) {
        const cx2 = Math.min(cellW - 1, Math.max(0, s.gx - ox)), cy2 = Math.min(cellH - 1, Math.max(0, s.gy - oy));
        s.l = cell[cy2 * cellW + cx2];
      }
    } else bakeAnimatedTiles(null, x0, y0);

    if (inspectLiquids) return { behind: behindMask.canvas, normal: normalMask.canvas, composite: c };
    T.lig += performance.now() - tm;
    buildMs += performance.now() - t0;
    phaseMs.load += T.load; phaseMs.tree += T.tree; phaseMs.wall += T.wall; phaseMs.tile += T.tile; phaseMs.liq += T.liq; phaseMs.lig += T.lig;
    built++;
    const front = foreground ? { canvas: foreground.ctx.canvas, dx: foreground.dx, dy: foreground.dy } : null;
    return { canvas: c, solids: solid?.canvas, motion, waterMotion, w, h, liq: staticLiquids.length > 0, surf, torches, animatedTiles, pylons, shimmer: createShimmerPatch(shimmerTiles, shimmerPartial), dustSources: dustBuckets?.filter(Boolean), front };
  }

  function pump() {
    while (building.size < 4 && queue.length) {
      const { cx, cy } = queue.shift();
      const key = cx + ',' + cy;
      if (building.has(key)) continue;
      const old = chunks.get(key);
      if (old && !old.stale && (!fallPlan?.blocks.has(key) || old.solids)) continue;   // 已有且不脏：跳过；脏块重建后原地替换（不闪）
      building.add(key);
      build(cx, cy).then((res) => {
        building.delete(key);
        if (res) {
          chunks.set(key, res);
          if (chunks.size > MAX_CHUNKS) {
            // LRU：Map 的迭代顺序就是插入顺序
            const first = chunks.keys().next().value;
            if (first !== undefined) chunks.delete(first);
          }
          onBuilt && onBuilt();
        }
        pump();
      }).catch((e) => {
        // 单块构建失败不能卡死整条流水线（building 里的 key 不清掉，pump 会永远等它）
        building.delete(key);
        failed++;
        console.warn('[MapViewer] 分块构建失败', key, e);
        pump();
      });
    }
  }

  let onBuilt = null;

  // 视口覆盖：draw() 与 drawWorld() 必须用同一个范围（Codex seq 63 ROI 1）。
  // 之前 draw() 用 ceil(格宽/CHUNK) 估块数、drawWorld() 用按块索引算实际块数，
  // 边界上前者放行、后者拒建，1.3× 时就出现「整屏黑、块一块块补」。
  function coverage(cam, viewW, viewH) {
    const x0 = Math.max(0, Math.floor(cam.x / CHUNK));
    const y0 = Math.max(0, Math.floor(cam.y / CHUNK));
    const x1 = Math.min(Math.floor((world.w - 1) / CHUNK), Math.floor((cam.x + viewW / cam.z) / CHUNK));
    const y1 = Math.min(Math.floor((world.h - 1) / CHUNK), Math.floor((cam.y + viewH / cam.z) / CHUNK));
    let need = 0, ready = 0;
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        if (cx < 0 || cy < 0 || cx * CHUNK >= world.w || cy * CHUNK >= world.h) continue;
        need++;
        const c = chunks.get(cx + ',' + cy);
        if (c && !c.stale) ready++;
      }
    }
    return { x0, y0, x1, y1, need, ready, missing: need - ready };
  }

  function chunkDestination(cam, scale, x, y, w, h) {
    const left = cam.x + Math.floor((x - cam.x) * scale) / scale;
    const top = cam.y + Math.floor((y - cam.y) * scale) / scale;
    const right = cam.x + (Math.ceil((x + w - cam.x) * scale) + 1) / scale;
    const bottom = cam.y + (Math.ceil((y + h - cam.y) * scale) + 1) / scale;
    // 保留旧缩放比例给树、家具和块内精灵；相邻块以同一个 floor 边界分配设备像素。
    const edgeX = cam.x + Math.floor((x + w - cam.x) * scale) / scale;
    const edgeY = cam.y + Math.floor((y + h - cam.y) * scale) / scale;
    return { x: left, y: top, w: right - left, h: bottom - top, edgeX, edgeY };
  }

  function blitChunk(ctx, image, dest, chunk, dx = 0, dy = 0) {
    const sx = dest.w / chunk.canvas.width, sy = dest.h / chunk.canvas.height;
    const x = dest.x + dx * sx, y = dest.y + dy * sy;
    const w = Math.min(image.width * sx, dest.edgeX - x);
    const h = Math.min(image.height * sy, dest.edgeY - y);
    if (w <= 0 || h <= 0) return;
    // 裁源框而不是拉伸最后一行。半透明水在分块界线上只合成一次。
    ctx.drawImage(image, 0, 0, Math.min(image.width, w / sx), Math.min(image.height, h / sy), x, y, w, h);
  }

  // 树冠/树枝（TileDrawing.cs:8211 DrawTrees）：原版是在屏幕空间一次性画整棵树，
  // 不做分块裁剪；树冠高度可达 96–140px、宽度 114–116px，跨过 64 格块的边界时会被
  // 分块画布的边缘切掉（图里「树冠只剩一半 / 上半截消失」就是这个原因）。
  // 现在块只烘墙、方块、液体，树按视口每帧重画。
  // 树冠/树枝的亮度：原版是逐格 Lighting.GetColor（TileDrawing.cs:8211 的 DrawTrees 也吃光照），
  // 我们按同一个 lightAt 在树冠上取四点平均。这里**不能**再乘 1.2，也不能加 0.12 的下限：
  // 那两条会让树冠比同一片地砖亮 1~2 档，夜里就是「树冠在发光」（用户 m12836 报的现象）。
  function treeLight(cx, cy, dw, dh) {
    const b = (lightAt(cx - dw * 0.3, cy - dh * 0.55)
      + lightAt(cx, cy - dh * 0.55)
      + lightAt(cx + dw * 0.3, cy - dh * 0.55)
      + lightAt(cx, cy - dh * 0.12)) / 4;
    return Math.max(0, Math.min(1, b));
  }

  function treeSprite(img, sx, sy, sw, sh, brightness, paint, foliageIndex, foliageStyle = 0) {
    const bucket = Math.round(Math.max(0, Math.min(1, brightness)) * 32);
    const key = bucket === 32 ? null : img.__key + ':' + sx + ',' + sy + ',' + sw + ',' + sh + ':t' + bucket
      + ':' + paint + ':' + foliageIndex + ',' + foliageStyle;
    const hit = key && treeSprites.get(key);
    if (hit) {
      treeSprites.delete(key);
      treeSprites.set(key, hit);
      return hit;
    }

    // 按 TreePaintSystemData.cs:326–397 选涂漆规则，完成涂漆后再乘亮度。
    const painted = paint ? tinted(img, sx, sy, sw, sh, paint, false, getTreeFoliageSettings(foliageIndex, foliageStyle)) : null;
    if (bucket === 32) return painted || img;

    const sprite = document.createElement('canvas');
    sprite.width = sw;
    sprite.height = sh;
    const g = sprite.getContext('2d');
    if (painted) g.drawImage(painted, 0, 0);
    else g.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    // 黑色 source-atop 只衰减已有的预乘 RGB，保持每个像素的 alpha。
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = 'rgba(0,0,0,' + (1 - bucket / 32) + ')';
    g.fillRect(0, 0, sw, sh);

    treeSprites.set(key, sprite);
    if (treeSprites.size > MAX_TREE_SPRITES) treeSprites.delete(treeSprites.keys().next().value);
    return sprite;
  }

  function drawTrees(ctx, cam, viewW, viewH) {
    if (!world || !world.tiles) return;
    const x0 = Math.max(0, Math.floor(cam.x) - 10);
    const y0 = Math.max(0, Math.floor(cam.y) - 12);
    const w = Math.min(world.w - x0, Math.ceil(viewW / cam.z) + 20);
    const h = Math.min(world.h - y0, Math.ceil(viewH / cam.z) + 26);
    if (w <= 0 || h <= 0) return;
    const draws = collectTreeDraws(world, x0, y0, w, h);
    if (!draws.length) return;
    const ready = [];
    for (const d of draws) {
      const kind = d.kind === 'top' ? 'treetops' : 'treebranches';
      if (sheet(kind, d.style)) { ready.push(d); continue; }
      requestSheet(kind, d.style).then(() => { onBuilt && onBuilt(); });
    }
    if (!ready.length) return;
    const px = (v) => v / TILE;                       // 世界像素 → 格（ctx 是 1 单位 = 1 格）
    // collectTreeDraws 的 ax/ay 是「相对 x0/y0 的像素偏移」，要加回扫描原点才是世界坐标。
    const axT = (v) => x0 + v / TILE;
    const ayT = (v) => y0 + v / TILE;
    const scale = ctx.getTransform ? ctx.getTransform().a : cam.z;
    for (const d of ready) {
      const isTop = d.kind === 'top';
      const img = sheet(isTop ? 'treetops' : 'treebranches', d.style);
      // 尺寸来自 GetCommonTreeFoliageData（树木样式决定，80×80 / 114×96 / 116×96 / 80×140…），
      // 不是「图宽/3」——多行树冠图（空心树 3/19/20）用这个公式会取错帧。
      const sw = d.w, sh = d.h;
      let sx, sy, dx, dy, dw = px(sw), dh = px(sh);
      if (isTop) {
        sx = d.frame * (sw + 2); sy = 0;
        let ax = axT(d.ax), ay = ayT(d.ay);
        // 树冠底边接的是下一格树干的上边。跟随树干所在块的吸附和重叠，
        // 原版 (8,16) 锚点保留，贴图底行与树干顶行在同一设备像素相接。
        const cx = Math.floor(ax / CHUNK), cy = Math.floor(ay / CHUNK);
        const trunk = chunks.get(cx + ',' + cy);
        if (trunk && !trunk.stale) {
          const x = cx * CHUNK, y = cy * CHUNK;
          const at = chunkDestination(cam, scale, x, y, trunk.w, trunk.h);
          ax = at.x + (ax - x) * at.w / trunk.w;
          ay = at.y + (ay - y) * at.h / trunk.h;
        }
        dx = ax - dw / 2; dy = ay - dh;
      } else {
        sx = d.kind === 'branchL' ? 0 : 42;
        sy = d.frame * 42;
        dw = px(40); dh = px(40);
        dx = d.kind === 'branchL' ? axT(d.ax) - px(40) : axT(d.ax);
        dy = ayT(d.ay) - px(d.kind === 'branchL' ? 24 : 30);
      }
      if (sx + sw > img.width || sy + sh > img.height) continue;
      // 树不像方块那样烘进分块的光照，这里按格光做亮度近似（和实体层同一个 lightAt）。
      const b = treeLight(axT(d.ax), ayT(d.ay), dw, dh);
      const spr = treeSprite(img, sx, sy, sw, sh, b, d.paint, d.style);
      if (spr === img) ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
      else ctx.drawImage(spr, dx, dy, dw, dh);
    }
  }

  function visitAnimationChunks(cam, viewW, viewH, visit, margin = 1) {
    const right = cam.x + viewW / cam.z, bottom = cam.y + viewH / cam.z;
    // 家具和火焰可跨出一格，独立的粒子路径可指定更宽的范围。
    for (let cx = Math.max(0, Math.floor((cam.x - margin) / CHUNK)); cx <= Math.floor((right + margin) / CHUNK); cx++) {
      for (let cy = Math.max(0, Math.floor((cam.y - margin) / CHUNK)); cy <= Math.floor((bottom + margin) / CHUNK); cy++) {
        const c = chunks.get(cx + ',' + cy);
        if (c && !c.stale && visit(c, cx, cy, right, bottom)) return true;
      }
    }
    return false;
  }

  function visitVisibleTorches(cam, viewW, viewH, visit) {
    return visitAnimationChunks(cam, viewW, viewH, (c, cx, cy, right, bottom) => {
      for (const t of c.torches) {
        const x = t.x - 4 / TILE, y = t.y + (t.top - 4) / TILE, size = TORCH_PATCH / TILE;
        if (x >= right || y >= bottom || x + size <= cam.x || y + size <= cam.y) continue;
        if (!visit) return true;
        visit(t, c, cx, cy);
      }
      return false;
    });
  }

  function visitVisibleTiles(cam, viewW, viewH, visit) {
    return visitAnimationChunks(cam, viewW, viewH, (c, cx, cy, right, bottom) => {
      for (const t of c.animatedTiles) {
        const y = t.y + t.spec.top / TILE, pad = t.wind ? 3 / TILE : 0;
        if (t.x - pad >= right || y >= bottom || t.x + 1 + pad <= cam.x || y + t.spec.height / TILE <= cam.y) continue;
        if (visit(t, c, cx, cy)) return true;
      }
      return false;
    });
  }

  function visitVisibleDust(cam, viewW, viewH, visit) {
    let remaining = DUST_LIMIT;
    return visitAnimationChunks(cam, viewW, viewH, (c, cx, cy, right, bottom) => {
      if (!c.dustSources) return false;
      for (const d of c.dustSources) {
        if (d.kind === 12 && d.shine < 30) continue;
        if (d.x >= right + DUST_REACH || d.y >= bottom + DUST_REACH
          || d.x + DUST_REACH <= cam.x || d.y + DUST_REACH <= cam.y) continue;
        if (!visit) return true;
        visit(d);
        if (--remaining <= 0) return true;
      }
      return false;
    }, DUST_REACH);
  }

  function drawTileDust(ctx, cam, viewW, viewH, now, fallLight) {
    if (!dustStamp || !Number.isFinite(now)) return 0;
    const tick = tileAnimationTick(now);
    const right = cam.x + viewW / cam.z, bottom = cam.y + viewH / cam.z;
    let emitter, clipped = false, drawn = 0;
    function draw(id, variant, style, dx, dy, size, alpha) {
      const span = size / TILE, x = emitter.x + dx / TILE - span / 2, y = emitter.y + dy / TILE - span / 2;
      if (x >= right || y >= bottom || x + span <= cam.x || y + span <= cam.y) return;
      if (!clipped) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(cam.x, cam.y, right - cam.x, bottom - cam.y);
        ctx.clip();
        clipped = true;
      }
      ctx.globalAlpha = alpha;
      ctx.drawImage(dustStamp(id, variant, style), x, y, span, span);
      drawn++;
    }
    if (dustAnimation) visitVisibleDust(cam, viewW, viewH, d => {
      emitter = d;
      sampleTileDust(d, tick & ~1, draw);
    });
    const beforeFalls = drawn;
    if (fallDust && fallLight) {
      const window = Math.floor(tick / WATERFALL_DUST_WINDOW) * WATERFALL_DUST_WINDOW;
      if (fallDustPlan !== fallPlan || fallDustWindow !== window) {
        fallDustPlan = fallPlan;
        fallDustWindow = window;
        fallDustEvents = waterfallDustEvents(fallPlan.pieces, window - WATERFALL_DUST_WINDOW,
          window + WATERFALL_DUST_WINDOW - 1);
      }
      for (const event of fallDustEvents) {
        if (drawn - beforeFalls >= WATERFALL_DUST_LIMIT) break;
        if (event.tick > tick || tick - event.tick >= WATERFALL_DUST_WINDOW) continue;
        const c = chunks.get(Math.floor(event.x / CHUNK) + ',' + Math.floor(event.y / CHUNK));
        if (!c || c.stale) continue;
        emitter = event;
        sampleWaterfallDust(event, tick, Math.max(...fallLight(event.x, event.y)), draw);
      }
    }
    if (clipped) ctx.restore();
    return drawn - beforeFalls;
  }

  function visitPylons(cam, viewW, viewH, visit) {
    return visitAnimationChunks(cam, viewW, viewH, (c, cx, cy, right, bottom) => {
      for (const p of c.pylons) {
        if (p.x >= right || p.y - 1 >= bottom || p.x + 3 <= cam.x || p.y + 4 <= cam.y) continue;
        if (!visit) return true;
        visit(p);
      }
      return false;
    }, 4);
  }

  const pylonHalo = Array.from({ length: 6 }, (_, i) => {
    const angle = i * 2 * Math.PI / 6;
    return [Math.cos(angle), Math.sin(angle)];
  });

  function drawPylons(ctx, cam, viewW, viewH, now) {
    const img = sheet('extra', 181);
    if (!img) return;
    const batch = [];
    visitPylons(cam, viewW, viewH, p => {
      const f = pylonCrystalFrame(img.width, img.height, p.style, p.x, p.y, now ?? 0, tileAnimation);
      if (f.sw && f.sh) batch.push({ p, f, dx: p.x + (f.x - f.sw / 2) / TILE, dy: p.y + (f.y - f.sh / 2) / TILE });
    });
    if (!batch.length) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(cam.x, cam.y, viewW / cam.z, viewH / cam.z);
    ctx.clip();
    ctx.globalAlpha = 0.7;
    for (const { p, f, dx, dy } of batch) {
      ctx.drawImage(p.sprite ?? img, p.sprite ? 0 : f.sx, f.sy, f.sw, f.sh, dx, dy, f.sw / TILE, f.sh / TILE);
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const { f, dx, dy } of batch) {
      ctx.globalAlpha = f.glow;
      for (const [x, y] of pylonHalo) {
        ctx.drawImage(img, f.sx, f.sy, f.sw, f.sh,
          dx + x * f.radius / TILE, dy + y * f.radius / TILE, f.sw / TILE, f.sh / TILE);
      }
    }
    ctx.restore();
  }

  function shimmerVisible(patch, cam, right, bottom) {
    return patch && patch.x < right && patch.y < bottom && patch.x + patch.w > cam.x && patch.y + patch.h > cam.y;
  }

  function updateShimmerBase(patch) {
    if (patch.phase === animPhase) return;
    patch.phase = animPhase;
    const { base, tiles } = patch;
    base.clearRect(0, 0, base.canvas.width, base.canvas.height);
    for (const L of tiles) {
      // :708。地图只有前景这趟，底色乘 0.75。
      base.globalAlpha = Math.min(1, L.opacity * DEFAULT_OPACITY[3]);
      base.drawImage(shimmerAtlas.base, L.sx, L.isSurface ? 1280 : L.sy + animPhase * 80,
        L.sw, L.sh, L.dx, L.dy, L.sw, L.sh);
    }
    // 连接到同一微光池的斜坡和半砖开口也用相同四角底色。坡形已由背水图集裁好。
    for (const L of patch.partial) {
      base.globalAlpha = L.alpha;
      base.drawImage(L.mask, (L.x - patch.x) * TILE + L.ox, (L.y - patch.y) * TILE + L.oy);
    }
    // 不在这里做「恒定透明度就只裁剪一次」的优化：色图最终要和分块用同一套
    // 设备像素吸附（见 shimmerDestination），遮罩交给 source-in 一视同仁。
  }

  const shimmerBuffers = {};
  function shimmerBuffer(key, w, h) {
    const previous = shimmerBuffers[key];
    if (previous?.canvas.width === w && previous.canvas.height === h) return previous;
    return shimmerBuffers[key] = shimmerContext(w, h);
  }

  // 分块画布在 chunkDestination 里做了整数设备像素吸附（floor 左上、ceil 右下再 +1）。
  // 微光不走分块烘焙，若按精确世界坐标画，池底/池边和方块之间最多差 1 个设备像素，
  // 缝隙里露出背景色（用户 m16433 报的「液体和物块间的缝隙」，只有微光池出现）。
  // 这里对整片色图做同样的整数吸附；右下不多盖 1 px，那是分块之间互相盖缝用的。
  function shimmerDestination(cam, scale, x, y, w, h) {
    const left = cam.x + Math.floor((x - cam.x) * scale) / scale;
    const top = cam.y + Math.floor((y - cam.y) * scale) / scale;
    const right = cam.x + Math.ceil((x + w - cam.x) * scale) / scale;
    const bottom = cam.y + Math.ceil((y + h - cam.y) * scale) / scale;
    return { x: left, y: top, w: right - left, h: bottom - top };
  }

  function drawShimmerBatch(ctx, patches, tick, x, y, w, h, at) {
    const grid = shimmerBuffer('grid', w + 1, h + 1);
    const pixels = grid.shimmerPixels ??= grid.createImageData(w + 1, h + 1);
    const { data } = pixels;
    let k = 0;
    for (let iy = 0; iy <= h; iy++) for (let ix = 0; ix <= w; ix++) {
      const color = shimmerBaseColor(x + ix, y + iy, tick);
      data[k++] = color[0]; data[k++] = color[1]; data[k++] = color[2]; data[k++] = 255;
    }
    grid.putImageData(pixels, 0, 0);
    const composite = shimmerBuffer('composite', w * TILE, h * TILE);
    composite.globalCompositeOperation = 'source-over';
    composite.imageSmoothingEnabled = false;
    composite.clearRect(0, 0, w * TILE, h * TILE);
    // 分块里的方块边界落在分数设备像素上，液体遮罩止于格边界时会差半个像素，
    // 缝隙里漏出背景色（m16433）。整块遮罩再右下一份，等于给每条池边扩 1 px。
    for (const patch of patches) {
      const dx = (patch.x - x) * TILE, dy = (patch.y - y) * TILE;
      composite.drawImage(patch.base.canvas, dx, dy);
      composite.drawImage(patch.base.canvas, dx + 1, dy + 1);
    }
    composite.globalCompositeOperation = 'source-in';
    composite.imageSmoothingEnabled = true;
    composite.imageSmoothingQuality = 'low';
    // 小图像素的中心对应格角，尺度放大后向左上偏移八个世界像素。
    composite.drawImage(grid.canvas, -TILE / 2, -TILE / 2, (w + 1) * TILE, (h + 1) * TILE);
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(composite.canvas, 0, 0, w * TILE, h * TILE, at.x, at.y, at.w, at.h);
    drawShimmerSparkle(ctx, patches, tick, x, y, w, h);
  }

  // 闪点仍按精确世界坐标画：它是加色小点，跟着吸附走会整体挪半个像素，
  // 和 check-shimmer-draw 里按格心算出的参考值对不上；底色才是要贴分块的那一层。
  function drawShimmerSparkle(ctx, patches, tick, x, y, w, h) {
    const width = w * TILE, height = h * TILE;
    const scratch = shimmerBuffer('sparkle', width, height);
    const pixels = scratch.shimmerPixels ??= scratch.createImageData(width, height);
    pixels.data.fill(0);
    const dst = pixels.data, atlas = shimmerAtlas.sparkle;
    const corners = scratch.shimmerCorners ??= new Float32Array((w + 1) * (h + 1) * 4);
    const alongRow = new Float32Array(4), stepX = new Float32Array(4);
    for (let edge = 0; edge < 2; edge++) {
      let k = 0;
      for (let iy = 0; iy <= h; iy++) for (let ix = 0; ix <= w; ix++) {
        const [r, g, b, raw] = shimmerGlitterColor(Boolean(edge), x + ix, y + iy, tick);
        const a = Math.max(0, Math.min(1, raw));
        corners[k++] = r * a; corners[k++] = g * a; corners[k++] = b * a; corners[k++] = a;
      }
      for (const patch of patches) for (const L of patch.glitters[edge]) {
        const tx = L.x - x, ty = L.y - y;
        if (tx < 0 || tx >= w || ty < 0 || ty >= h) continue;
        const tl = (ty * (w + 1) + tx) * 4, bl = tl + (w + 1) * 4;
        // :723。按原始 Opacity 乘图集强度，不把底色的 0.75 用到闪点。
        const sy = L.sy + 80 * shimmerFrame(Boolean(edge), L.x, L.y, tick);
        const strength = Math.min(1, L.opacity);
        const first = (L.ox + 0.5) / TILE;
        for (let row = 0; row < L.sh; row++) {
          const v = (L.oy + row + 0.5) / TILE;
          for (let c = 0; c < 4; c++) {
            const left = corners[tl + c] * (1 - v) + corners[bl + c] * v;
            const right = corners[tl + c + 4] * (1 - v) + corners[bl + c + 4] * v;
            alongRow[c] = left + (right - left) * first;
            stepX[c] = (right - left) / TILE;
          }
          let src = (sy + row) * SHIMMER_STRIDE + L.sx;
          let p = (((ty * TILE + L.oy + row) * width) + tx * TILE + L.ox) * 4;
          for (let col = 0; col < L.sw; col++, src++, p += 4) {
            const a = alongRow[3] + col * stepX[3];
            const opacity = atlas[src] * strength * a;
            if (!(opacity >= 0.5)) continue;
            const inv = 1 / a;
            dst[p] = (alongRow[0] + col * stepX[0]) * inv;
            dst[p + 1] = (alongRow[1] + col * stepX[1]) * inv;
            dst[p + 2] = (alongRow[2] + col * stepX[2]) * inv;
            dst[p + 3] = opacity;
          }
        }
      }
    }
    scratch.putImageData(pixels, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(scratch.canvas, 0, 0, width, height, x, y, w, h);
  }

  function drawShimmer(ctx, cam, viewW, viewH, patches, now) {
    if (!patches.length) return;
    const tick = shimmerClock && Number.isFinite(now) ? Math.floor(visualTicks(now)) : 0;
    const right = cam.x + viewW / cam.z, bottom = cam.y + viewH / cam.z;
    const scale = ctx.getTransform().a || cam.z;
    const visible = [];
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (const patch of patches) {
      if (!shimmerVisible(patch, cam, right, bottom)) continue;
      updateShimmerBase(patch);
      visible.push(patch);
      l = Math.min(l, patch.x); t = Math.min(t, patch.y);
      r = Math.max(r, patch.x + patch.w); b = Math.max(b, patch.y + patch.h);
    }
    if (!visible.length) return;
    l = Math.max(l, Math.floor(cam.x)); t = Math.max(t, Math.floor(cam.y));
    r = Math.min(r, Math.ceil(right)); b = Math.min(b, Math.ceil(bottom));
    const w = r - l, h = b - t;
    ctx.save();
    ctx.beginPath();
    ctx.rect(cam.x, cam.y, right - cam.x, bottom - cam.y);
    ctx.clip();
    // 相邻块同一片池子合成一张色图（色场在块边界才连续），再整体按设备像素吸附落笔。
    drawShimmerBatch(ctx, visible, tick, l, t, w, h, shimmerDestination(cam, scale, l, t, w, h));
    ctx.restore();
  }

  let lastShimmerTick = -1, lastTorchCheck = -1, lastFrameTick = -1;
  let lastLiquidCheck = -1;
  function needsLiquidFrame(cam, viewW, viewH, now) {
    if (!liveLiquids || !cam || !Number.isFinite(now) || !(cam.z > 0)) return false;
    const regular = liquidAtlasFrame(now, 0), slow = liquidAtlasFrame(now, 1);
    const key = regular + slow * 16;
    if (lastLiquidCheck === key) return false;
    lastLiquidCheck = key;
    return visitAnimationChunks(cam, viewW, viewH, (c, cx, cy, right, bottom) =>
      shimmerVisible(c.motion, cam, right, bottom) || shimmerVisible(c.waterMotion, cam, right, bottom) ||
      c.surf.some(L => L.gx < right && L.gy < bottom && L.gx + 1 > cam.x && L.gy + 1 > cam.y), 0);
  }

  function needsTileAnimFrame(cam, viewW, viewH, now) {
    if (!cam || ![cam.x, cam.y, cam.z, viewW, viewH, now].every(Number.isFinite) || !(cam.z > 0 && viewW > 0 && viewH > 0)) return false;
    const shimmerTick = shimmerClock && shimmerAtlas ? Math.floor(visualTicks(now)) : -1;
    const shimmerChanged = shimmerTick >= 0 && shimmerTick !== lastShimmerTick;
    lastShimmerTick = shimmerTick;
    if (!torchAtlas && !tileAtlas && !dustStamp && !shimmerChanged) return false;
    const step = torchStep(now);
    const tick = tileAnimationTick(now), previous = lastFrameTick;
    const previousTorchStep = lastTorchCheck;
    const torchChanged = torchAtlas && step !== previousTorchStep;
    lastTorchCheck = step;
    lastFrameTick = tick;
    const furnitureChanged = tileAtlas && tick !== previous;
    const discoChanged = torchDiscoPhase(step) !== torchDiscoPhase(previousTorchStep);
    const dustChanged = dustAnimation && (tick >> 1) !== (previous >> 1);
    if (!torchChanged && !furnitureChanged && !dustChanged && !(tileAtlas && discoChanged) && !shimmerChanged) return false;
    if (coverage(cam, viewW, viewH).need > MAX_BUILD_CHUNKS) return false;
    return Boolean((shimmerChanged && visitAnimationChunks(cam, viewW, viewH, (c, cx, cy, right, bottom) =>
      shimmerVisible(c.shimmer, cam, right, bottom), 0))
       || (torchChanged && visitVisibleTorches(cam, viewW, viewH))
      || ((furnitureChanged || (tileAtlas && discoChanged)) && visitVisibleTiles(cam, viewW, viewH,
        t => previous < 0 || (t.glow?.disco && discoChanged) || (t.wind ? (tick >> 1) !== (previous >> 1)
           : tileAnimationFrame(t.type, tick + t.spec.offset) !== tileAnimationFrame(t.type, previous + t.spec.offset))))
       || (dustChanged && visitVisibleDust(cam, viewW, viewH))
       || (tileAnimation && tick !== previous && visitPylons(cam, viewW, viewH)));
  }

  function drawAnimatedTiles(ctx, cam, viewW, viewH, now) {
    if (!tileAtlas) return;
    const tick = tileAnimationTick(now ?? 0), scale = ctx.getTransform().a;
    let clipped = false;
    const glows = [];
    const disco = torchDiscoPhase(torchStep(now ?? 0));
    visitVisibleTiles(cam, viewW, viewH, (t, c, cx, cy) => {
      if (!clipped) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(cam.x, cam.y, viewW / cam.z, viewH / cam.z);
        ctx.clip();
        clipped = true;
      }
      const at = chunkDestination(cam, scale, cx * CHUNK, cy * CHUNK, c.w, c.h);
      const sx = at.w / c.canvas.width, sy = at.h / c.canvas.height;
      const x = at.x + (t.x - cx * CHUNK) * TILE * sx;
      const y = at.y + ((t.y - cy * CHUNK) * TILE + t.spec.top) * sy;
      if (t.wind) {
        const { kind, depth, anchoredBelow } = t.wind;
        const [top, bottom] = tileWindOffsets(kind, t.x, t.y, depth, anchoredBelow, tick);
        ctx.save();
        ctx.transform(1, 0, (bottom - top) * sx / (TILE * sy), 1, x + top * sx, y);
        ctx.drawImage(t.atlas, 0, 0, TILE * sx, TILE * sy);
        ctx.restore();
      } else {
        const frame = tileAnimationFrame(t.type, tick + t.spec.offset);
        ctx.drawImage(t.atlas, frame * TILE, 0, TILE, t.spec.height, x, y, TILE * sx, t.spec.height * sy);
        if (t.glow) glows.push({ glow: t.glow, frame, x, y, w: TILE * sx, h: t.spec.height * sy });
      }
      return false;
    });
    if (glows.length) {
      // XNA 的预乘混合同时衰减底色与加色，Canvas 将两步分别分批画。
      const blit = ({ glow, frame, x, y, w, h }, img) => {
        ctx.drawImage(img, glow.fx + (glow.disco ? disco * TILE : 0), glow.fy + frame * glow.step, TILE, TILE, x, y, w, h);
      };
      for (const item of glows) if (item.glow.mask) blit(item, item.glow.mask);
      ctx.globalCompositeOperation = 'lighter';
      for (const item of glows) blit(item, item.glow.image);
    }
    if (clipped) ctx.restore();
  }

  function drawTileAnimOverlay(ctx, cam, viewW, viewH, now) {
    if (!torchAtlas || !Number.isFinite(now)) return;
    const step = torchStep(now), scale = ctx.getTransform().a;
    const batch = [];
    visitVisibleTorches(cam, viewW, viewH, (t, c, cx, cy) => {
      const at = chunkDestination(cam, scale, cx * CHUNK, cy * CHUNK, c.w, c.h);
      const sx = at.w / c.canvas.width, sy = at.h / c.canvas.height;
      batch.push({
        atlas: t.atlas,
        fx: torchPhase(t.seed, step) * TORCH_PATCH,
        fy: t.atlas.disco ? torchDiscoPhase(step) * TORCH_PATCH : 0,
        x: at.x + ((t.x - cx * CHUNK) * TILE - 4) * sx,
        y: at.y + ((t.y - cy * CHUNK) * TILE + t.top - 4) * sy,
        w: TORCH_PATCH * sx, h: TORCH_PATCH * sy,
      });
    });
    if (!batch.length) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(cam.x, cam.y, viewW / cam.z, viewH / cam.z);
    ctx.clip();
    const draw = (r, img) => ctx.drawImage(img, r.fx, r.fy, TORCH_PATCH, TORCH_PATCH, r.x, r.y, r.w, r.h);
    for (const r of batch) if (r.atlas.over) draw(r, r.atlas.over);
    ctx.globalCompositeOperation = 'lighter';
    for (const r of batch) draw(r, r.atlas.add);
    ctx.restore();
  }

  function drawWorld(ctx, cam, viewW, viewH, bitmap, now) {
    const cov = coverage(cam, viewW, viewH);
    const x0 = cov.x0, y0 = cov.y0, x1 = cov.x1, y1 = cov.y1;
    // 一屏需要的块数超过上限就别建了（缩得很远时一屏可能几百块，建完也没人看，
    // 该走 mapstyle 位图）。启动瞬间 cam.z 还没定下来时也会命中这里，避免白建一屏的块。
    const need = cov.need;
    const allowBuild = need <= MAX_BUILD_CHUNKS;
    lastView = { z: Math.round(cam.z * 100) / 100, need, ready: cov.ready, missing: cov.missing, x0, y0, x1, y1 };
    if (drawLog.length < 24) drawLog.push({ t: Math.round(performance.now()), z: lastView.z, need, x0, y0 });
    // 视口变了（缩放/平移）就把还没开工的旧队列丢掉：缩小一次可能挂上几百个没人看的块，
    // pump 会一直拿 CPU 去建它们，滚动起来反而更卡。
    if (!allowBuild && queue.length) queue.length = 0;
    fallPlan = falls && allowBuild ? falls.forView(cov, cam, viewW, viewH, showEcho) : null;
    const fronts = [], shimmerChunks = [], solids = [], prepared = [], liquidMotion = [];
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        if (cx < 0 || cy < 0 || cx * CHUNK >= world.w || cy * CHUNK >= world.h) continue;
        const key = cx + ',' + cy;
        const c = chunks.get(key);
        if (c && !c.stale) {
          chunks.delete(key); chunks.set(key, c); // 提升到 LRU 末尾
          // 设备像素对齐：相邻块共用同一个整数屏幕边缘（Codex seq 63 ROI 2）。
          // 分数缩放（3.7×/5.6×）下直接按世界坐标 drawImage，两块各自的分数边界会差 1px 露底，
          // 表现为等距竖条纹。这里把每条边先吸附到设备像素再换算回世界坐标。
          const scale = ctx.getTransform ? ctx.getTransform().a : cam.z;
          const dest = chunkDestination(cam, scale, cx * CHUNK, cy * CHUNK, c.w, c.h);
          blitChunk(ctx, c.canvas, dest, c);
          if (c.solids) {
            solids.push({ c, dest });
            if (fallPlan?.blocks.has(key)) prepared.push({ cx, cy, c, dest });
          } else if (fallPlan?.blocks.has(key) && !building.has(key) && !queue.some(q => q.cx === cx && q.cy === cy)) {
            queue.push({ cx, cy });
          }
          if (c.front) fronts.push({ c, dest });
          if (c.motion) liquidMotion.push({ layer: c.motion, c, dest });
          if (c.waterMotion) liquidMotion.push({ layer: c.waterMotion, c, dest });
          if (c.shimmer) shimmerChunks.push(c.shimmer);
        } else if (bitmap) {
          // 这一块还没建好：只把「这一块」用一格一像素的小地图位图垫上（Codex seq 63 ROI 1）。
          // 整屏垫底会盖住已经在旁边的贴图块，看起来像「越放大越像小地图」。
          const sc0 = ctx.getTransform ? ctx.getTransform().a : cam.z;
          const snap0lo = (wx) => cam.x + Math.floor((wx - cam.x) * sc0) / sc0;
          const snap0hi = (wx) => cam.x + Math.ceil((wx - cam.x) * sc0) / sc0;
          const L0 = cx * CHUNK, T0 = cy * CHUNK;
          const cw0 = Math.min(CHUNK, world.w - L0), ch0 = Math.min(CHUNK, world.h - T0);
          ctx.drawImage(bitmap, L0, T0, cw0, ch0, snap0lo(L0), snap0lo(T0), snap0hi(L0 + cw0) - snap0lo(L0), snap0hi(T0 + ch0) - snap0lo(T0));
          if (allowBuild && !building.has(key) && !queue.some((q) => q.cx === cx && q.cy === cy)) {
            queue.push({ cx, cy });
          }
        } else if (allowBuild && !building.has(key) && !queue.some((q) => q.cx === cx && q.cy === cy)) {
          if (c) chunks.delete(key);   // 过期的块先丢掉，重建完再放回来
          // 缩得太远时不建新块：一屏上百个 64 格块，建完也没人看（低缩放该走 mapstyle 位图）。
          queue.push({ cx, cy });
        }
      }
    }
    drawAnimatedTiles(ctx, cam, viewW, viewH, now);
    drawTileAnimOverlay(ctx, cam, viewW, viewH, now);
    drawPylons(ctx, cam, viewW, viewH, now);
    let drawn = 0, sources = 0, ms = 0;
    let fallLight;
    if (falls) drawTrees(ctx, cam, viewW, viewH);
    if (fallPlan?.pieces.length && prepared.length) {
      const start = performance.now();
      const right = cam.x + viewW / cam.z, bottom = cam.y + viewH / cam.z;
      const light = lighting.enabled ? lightFieldCover(Math.floor(cam.x), Math.floor(cam.y),
        Math.ceil(right) - Math.floor(cam.x), Math.ceil(bottom) - Math.floor(cam.y)) : null;
      // 静水已从 B 档的提亮曲线分出，瀑布水也从相同的原始 RGB 场取样。
      let raw = light?.rawCanvas && waterfallRawLight.get(light.rawCanvas);
      if (light?.rawCanvas && !raw) {
        raw = light.rawCanvas.getContext('2d').getImageData(0, 0, light.cw, light.chh).data;
        waterfallRawLight.set(light.rawCanvas, raw);
      }
      const lightRGBAt = fallLight = (x, y) => {
        if (!lighting.enabled) return [255, 255, 255];
        const dx = x - light?.x0, dy = y - light?.y0;
        if (light?.px && dx >= 0 && dx < light.cw && dy >= 0 && dy < light.chh) {
          const i = (dy * light.cw + dx) * 4;
          return [light.px[i], light.px[i + 1], light.px[i + 2]];
        }
        const b = lightAt(x, y) * 255;
        return [b, b, b];
      };
      const waterRGBAt = (x, y) => {
        const dx = x - light?.x0, dy = y - light?.y0;
        if (!raw || !(dx >= 0 && dx < light.cw && dy >= 0 && dy < light.chh)) return lightRGBAt(x, y);
        const i = (dy * light.cw + dx) * 4;
        return [raw[i], raw[i + 1], raw[i + 2]];
      };
      const poolTopAt = (x, y, oy) => {
        const cx = Math.floor(x / CHUNK), cy = Math.floor(y / CHUNK);
        const entry = prepared.find(p => p.cx === cx && p.cy === cy);
        if (!entry) return null;
        const { dest, c } = entry;
        return Math.min(dest.edgeY, dest.y + ((y - cy * CHUNK) * TILE + oy) * dest.h / c.canvas.height);
      };
      ctx.save();
      ctx.beginPath();
      ctx.rect(cam.x, cam.y, right - cam.x, bottom - cam.y);
      ctx.clip();
      ctx.beginPath();
      for (const { cx, cy, c } of prepared) ctx.rect(cx * CHUNK, cy * CHUNK, c.w, c.h);
      ctx.clip();
      const drawnSources = new Set();
      drawn = drawWaterfalls(ctx, world, cam.x, cam.y, right, bottom, query.get('anim') === '0' ? 0 : (now ?? 0),
        { pieces: fallPlan.pieces, lightRGBAt, waterRGBAt, poolTopAt, rain: fallRain, drawnSources });
      sources = drawnSources.size;
      ctx.restore();
      ms = performance.now() - start;
    }
    // 原版 Main.cs:64955–64970：非实心块 → 瀑布 → 实心块 → 前景液体。
    for (const { c, dest } of solids) blitChunk(ctx, c.solids, dest, c);
    drawShimmer(ctx, cam, viewW, viewH, shimmerChunks, now);
    for (const { c, dest } of fronts) {
      const { canvas, dx, dy } = c.front;
      blitChunk(ctx, canvas, dest, c, dx, dy);
    }
    const liquidStart = performance.now();
    let updates = 0, liquidCells = 0;
    if (liquidMotion.length) {
      const regular = liquidAtlasFrame(now ?? 0, 0), slow = liquidAtlasFrame(now ?? 0, 1);
      const right = cam.x + viewW / cam.z, bottom = cam.y + viewH / cam.z;
      for (const { layer: L, c, dest } of liquidMotion) {
        if (!shimmerVisible(L, cam, right, bottom)) continue;
        updates += Number(paintLiquidLayer(L, regular, slow));
        liquidCells += L.items.length;
        blitChunk(ctx, L.ctx.canvas, dest, c, L.dx, L.dy);
      }
    }
    const liquidMs = performance.now() - liquidStart;
    const waterfallDust = drawTileDust(ctx, cam, viewW, viewH, now, fallLight);
    pump();
    const visible = fallPlan?.pieces.length ?? 0;
    lastFalls = { drawn, sources, ms, visible, candidates: fallPlan?.candidates ?? 0,
      rain: fallRain ? (fallPlan?.pieces.filter(piece => piece.rain).length ?? 0) : 0 };
    return { drawn, ms, liquidMs, liquidCells, liquidUpdates: updates, waterfallDust };
  }

  // 水面高光只依赖绝对格坐标、时间与格光，平移视口不改波相，绘制高光无需重烘该分块。
  function drawWaves(ctx, cam, viewW, viewH, t) {
    const x0 = Math.floor(cam.x / CHUNK), y0 = Math.floor(cam.y / CHUNK);
    const x1 = Math.floor((cam.x + viewW / cam.z) / CHUNK), y1 = Math.floor((cam.y + viewH / cam.z) / CHUNK);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const c = chunks.get(cx + ',' + cy);
        if (!c || !c.surf) continue;
        for (const s of c.surf) {
          const lf = s.l / 255;
          if (lf < 0.06) continue;
          const wave = waveOffset(s.gx, s.gy, t, s.style);
          const a = wave.alpha * lf;
          if (a <= 0.01) continue;
          const ox = Math.max(0, s.ox);
          // 这里的 ctx 由 draw() 设成「1 世界单位 = 1 格」，块也是按格 drawImage 的，
          // 所以像素量要除以 TILE；早先按世界像素画，整层被推到屏幕外（波浪看不见）。
          const dy = s.gy + (s.oy + Math.min(Math.max(0, s.sh - 2), Math.max(0, wave.dy))) / TILE;
          ctx.globalAlpha = a;
          ctx.fillStyle = s.style === 1 ? 'rgb(255,190,120)'
            : s.style === 11 ? 'rgb(255,225,160)'
              : s.style === 14 ? 'rgb(220,190,255)' : 'rgb(170,215,255)';
          const left = Math.max(ox, ox + wave.dx);
          ctx.fillRect(s.gx + left / TILE, dy, Math.max(0, s.sw + ox - left) / TILE, Math.min(2, s.sh) / TILE);
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  // 实时数据：按格坐标作废分块（覆盖到的块标脏重入队），跨块边界自动全算。
  function invalidate(gx0, gy0, gw, gh) {
    falls?.invalidate();
    // 签名是 (x0, y0, x1, y1)，不是宽高；传宽高会让大坐标格一次都不失效（Codex seq 47）。
    framing.invalidate(gx0 - 2, gy0 - 2, gx0 + gw + 1, gy0 + gh + 1);
    // 地形变了光照也会变（挡住光源/新开洞穴），共用网格必须一起作废。
    bumpLight();
    const cx0 = Math.max(0, Math.floor((gx0 - 2) / CHUNK)), cy0 = Math.max(0, Math.floor((gy0 - 2) / CHUNK));
    const cx1 = Math.min(Math.floor((world.w - 1) / CHUNK), Math.floor((gx0 + gw + 1) / CHUNK));
    let bottom = gy0 + gh + 1;
    if (tileAtlas && bottom < world.h && Math.floor(bottom / CHUNK) !== Math.floor((bottom + WIND_VINE_DEPTH) / CHUNK)) {
      for (let x = Math.max(0, gx0); x < Math.min(world.w, gx0 + gw); x++) {
        if (isWindVine(world.tiles.type[x * world.h + bottom])) {
          bottom += WIND_VINE_DEPTH;
          break;
        }
      }
    }
    const cy1 = Math.min(Math.floor((world.h - 1) / CHUNK), Math.floor(bottom / CHUNK));
    let n = 0;
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const key = cx + ',' + cy;
        const c = chunks.get(key);
        if (c) c.stale = true;
        // 只重建「已经有缓存」的块（= 刚画过的）。首轮拉 9 个 200×150 分段会覆盖 600×450 格，
        // 全排队就是 80 个块、十几秒的活；屏幕外的块等真的滚进视野时由 drawWorld 再排。
        if (c && !queue.some((q) => q.cx === cx && q.cy === cy)) queue.push({ cx, cy });
        n++;
      }
    }
    pump();
    return n;
  }

  // ---- 实体光照采样（给叠加层 #ov 用）------------------------------------
  // 按 16 格一块缓存，只算 16×16 的一小窗（比整块烘焙便宜），800 ms 过期。
  const lightCache = new Map();
  const LIGHT_CELL = 16;
  function lightAt(gx, gy) {
    if (!lighting.enabled) return 1;
    // 调用方给的常常是小数格（树锚点 1049.5、实体插值位置）：直接拿去索引 Float32Array
    // 会读到 undefined ⇒ NaN，旧的亮度滤镜遇到无效值会把树画成满亮度。
    // 「树冠在夜间发光」就是这个 NaN 造成的（m12836）。这里先落成整数格。
    gx = Math.floor(gx); gy = Math.floor(gy);
    if (!Number.isFinite(gx) || !Number.isFinite(gy)) return 0;
    const cx = Math.floor(gx / LIGHT_CELL), cy = Math.floor(gy / LIGHT_CELL);
    const key = cx + ',' + cy;
    const now = performance.now();
    let e = lightCache.get(key);
    if (!e || now - e.t > 800) {
      const pad = 2;
      const lm = lighting.compute(cx * LIGHT_CELL - pad, cy * LIGHT_CELL - pad, LIGHT_CELL + pad * 2, LIGHT_CELL + pad * 2);
      const arr = new Float32Array(LIGHT_CELL * LIGHT_CELL);
      const ww = lm.cw || (LIGHT_CELL + pad * 2);
      const px = lm.px;
      for (let yy = 0; yy < LIGHT_CELL; yy++) {
        for (let xx = 0; xx < LIGHT_CELL; xx++) {
          const o = ((yy + pad) * ww + (xx + pad)) * 4;
          arr[yy * LIGHT_CELL + xx] = (px[o] + px[o + 1] + px[o + 2]) / 765;
        }
      }
      e = { t: now, arr };
      if (lightCache.size > 512) lightCache.clear();
      lightCache.set(key, e);
    }
    const lx = Math.max(0, Math.min(LIGHT_CELL - 1, gx - cx * LIGHT_CELL));
    const ly = Math.max(0, Math.min(LIGHT_CELL - 1, gy - cy * LIGHT_CELL));
    return e.arr[ly * LIGHT_CELL + lx];
  }

  return {
    drawWorld,
    get waterfallStats() { return { ...lastFalls }; },
    drawTileAnimOverlay,
    needsTileAnimFrame,
    needsLiquidFrame,
    drawTrees,
    sheetStats,
    debugChunks: () => [...chunks.keys()],
    // 贴图晚到反向索引的自检钩子：看哪个 sheet 被哪些块引用；forget 用于模拟「图晚到」再触发补建。
    debugSheetUsers: () => [...sheetUsers.entries()].map(([k, v]) => [k, v.size]),
    debugForgetSheet: (sheetKey) => {
      const had = sheets.delete(sheetKey);
      const users = sheetUsers.get(sheetKey);
      if (users) for (const key of users) {
        const c = chunks.get(key);
        if (!c) continue;
        c.stale = true;
        const [cx, cy] = key.split(',').map(Number);
        if (!queue.some((q) => q.cx === cx && q.cy === cy)) queue.push({ cx, cy });
      }
      pump();
      return had;
    },
    debugDraws: () => drawLog,
    debugTreeSprite: treeSprite,
    debugLiquidMasks: (cx, cy) => build(cx, cy, true),
    drawWaves,
    lightAt,
    // 视口级光照网格（1 格 1 像素，LRU 8 块）；深度背景直接拿它当 multiply 蒙版用。
    lightField: lightFieldFor,
    lightFieldCover,
    invalidate,
    // 地形变了以后地表线要重算，然后所有块都得重建（天空范围/天光跟着变）
    // 15 秒一次的天际线刷新：地表没变就不要清分块。原来无条件 chunks.clear()，
    // 相当于每 15 秒把整屏重算一遍（84 块 ≈ 1–2 s 的活），静止时也会周期性卡一下。
    refreshSky: () => {
      const sig = () => {
        const step = Math.max(1, Math.floor(world.w / 16));
        let s = '';
        for (let x = 0; x < world.w; x += step) s += lighting.columnSky(x) + ',';
        return s;
      };
      const before = sig();
      lighting.refreshSky();
      if (sig() !== before) { chunks.clear(); bumpLight(); onBuilt && onBuilt(); }
    },
    onBuilt: (fn) => { onBuilt = fn; },
    get ready() { return true; },
    coverage: (cam, viewW, viewH) => coverage(cam, viewW, viewH),
    stats: () => ({ chunks: chunks.size, built, buildMs: Math.round(buildMs), failed, lightMs: lastLightMs, light: lighting.mode, view: lastView, field: { ...fieldStats }, sheets: { ...sheetStats, decodeMs: Math.round(sheetStats.decodeMs), mb: Math.round(sheetStats.bytes / 1048576) }, late: lateRebuilds, tintEvicts, phase: Object.fromEntries(Object.entries(phaseMs).map(([k, v]) => [k, Math.round(v)])) }),
    setLightMode: (m) => { lighting.setMode(m); lightCache.clear(); chunks.clear(); bumpLight(); onBuilt && onBuilt(); },
    // 回声涂层开关：默认关（= 游戏里没开回声视野，看不到被回声涂过的方块/墙）
    get showEcho() { return showEcho; },
    setShowEcho: (v) => {
      if (showEcho === !!v) return;
      showEcho = !!v;
      chunks.clear();
      onBuilt && onBuilt();
    },
    // 水动画：推进一帧并把最多 2 个含液体的分块标脏（下一帧绘制会自动重建）
    tickWater: () => {
      animPhase = (animPhase + 1) % 16;
      let n = 0;
      for (const [k, v] of chunks) {
        if (!v.liq || v.stale) continue;
        v.stale = true;
        queue.push({ cx: +k.split(",")[0], cy: +k.split(",")[1] });
        if (++n >= 2) break;
      }
      if (n) pump();
      return animPhase;
    },
    get lightMode() { return lighting.mode; },
    // 游戏内时刻（小时，0..24）→ 天光颜色/亮度。切时间要重算所有分块（天光染色会变）。
    setTime: (h) => { lighting.setTime(h); lightCache.clear(); chunks.clear(); bumpLight(); onBuilt && onBuilt(); },
    skyTint: () => lighting.skyTint,

    // 背景层：客户端把 Images/Background_<n> 以 parallax 0.1 水平平铺、按离地高度上移，
    // 再乘 ColorOfTheSkies（Main.cs:63696-63740）。我们照做，颜色用 light.js 的天光色。
    drawBackground: (ctx, cam, viewW) => {
      const cx = Math.floor(cam.x + viewW / 2);
      const cy = Math.floor(cam.y + 6);
      const picked = bgPicker.pick(cx, cy);
      const img = sheet('background', picked.id) || (requestSheet('background', picked.id), null);
      if (!img) return;
      const surf = Math.max(1, world.worldSurface || Math.floor(world.h * 0.27));
      if (cam.y > surf + 2) return;   // 客户端只在地表附近画（Main.cs:63715）
      const PX = 16, parallax = 0.1;
      const tint = lighting.skyTint;
      const key = img.__key + ':' + tint.map(v => v.toFixed(3)).join(',');
      let tex = bgTints.get(key);
      if (!tex) {
        if (bgTints.size > 12) bgTints.clear();
        const c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        g.globalCompositeOperation = 'multiply';
        g.fillStyle = 'rgb(' + Math.round(tint[0] * 255) + ',' + Math.round(tint[1] * 255) + ',' + Math.round(tint[2] * 255) + ')';
        g.fillRect(0, 0, c.width, c.height);
        g.globalCompositeOperation = 'destination-in';
        g.drawImage(img, 0, 0);
        tex = c;
        bgTints.set(key, tex);
      }
      // 以「格」为单位：贴图是像素图，1 格 = 16px
      const bw = img.width / PX, bh = img.height / PX;
      const span = Math.max(64, surf * PX - 600);
      const bgTopY = (-cam.y * PX) / span * 200 / PX;
      let start = -(((cam.x * PX * parallax) % img.width + img.width) % img.width) / PX - bw / 2;
      const right = cam.x + viewW + bw;
      ctx.imageSmoothingEnabled = true;
      for (let x = start; x < right; x += bw) {
        ctx.drawImage(tex, x, bgTopY, bw, bh);
      }
    },
    // 原版小地图的天光色带（MapHelper.CalcSkyGradient）：按世界 y 取色，
    // 贴图模式与低缩放小地图用它同一套配色，缩放切换时天色不会突变。
    skyColorAt: (wy) => {
      const surf = Math.max(1, world.worldSurface || Math.floor(world.h * 0.27));
      const t = Math.max(0, Math.min(1, wy / surf));
      const k = Math.floor((SKY_ROWS - 1) * t);
      const ci = (SKY_POS + k) * 4;
      return [COLORS[ci], COLORS[ci + 1], COLORS[ci + 2]];
    },
    clearChunks: () => chunks.clear(),
    // 预取一个「格」矩形用的贴图：在分块进入队列前先把图集解码起来，
    // 免得 UI 线程在 build 里 await 一堆首次解码。返回启动的贴图数。
    prefetch(x0, y0, w, h) {
      const need = new Set();
      const { type, wall, flags, liquid } = world.tiles;
      const xs = Math.max(0, Math.floor(x0)), ys = Math.max(0, Math.floor(y0));
      const xe = Math.min(world.w, Math.ceil(x0 + w)), ye = Math.min(world.h, Math.ceil(y0 + h));
      for (let x = xs; x < xe; x++) {
        for (let y = ys; y < ye; y++) {
          const i = x * world.h + y;
          const f = flags[i];
          if (f & F_ACTIVE) need.add('tiles/' + type[i]);
          if (wall[i]) need.add('walls/' + wall[i]);
          if (liquid[i]) {
            const kind = (f & F_SHIMMER) ? 3 : Math.max(0, ((f >> F_LIQUID_SHIFT) & 3) - 1);
            need.add('water/' + waterStyle(kind));
          }
        }
      }
      for (const k of need) {
        const [kind, id] = k.split('/');
        requestSheet(kind, Number(id));
      }
      return need.size;
    },
    debugLight: (x0, y0, w, h) => lighting.compute(x0, y0, w, h),
    debugChunk: (key) => chunks.get(key) || null,
    // 每列「地下起点」（给 index.html 的天空渐变 / 遮黑用）。
    // 从海平面（.wld 的 worldSurface）往下找第一个实体格：浮空岛、世界树都在海平面以上，
    // 于是它们背后仍然是天空，不会出现「岛下面一条黑柱」。
    groundY: (x) => {
      if (groundCache[x] >= 0) return groundCache[x];
      const sea = Math.max(1, Math.min(world.h - 1, world.worldSurface || Math.floor(world.h * 0.27)));
      let y = sea;
      for (; y < world.h; y++) {
        const i = x * world.h + y;
        if ((world.tiles.flags[i] & F_ACTIVE) || world.tiles.wall[i]) break;
      }
      groundCache[x] = y;
      return y;
    },
  };
}
