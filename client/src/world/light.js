// 静态 Color 光照：TileLightScanner 播种，LightingEngine 扩区，LightMap 两轮轴向扫线。
// 原版依据见 _analysis/decompiled/terraria1461n/Terraria/Graphics/Light/。
import { TILE_BLOCK_LIGHT } from './light-block.js';
import { F_ACTIVE, F_INACTIVE, F_LIQUID_SHIFT, F_SHIMMER, F_HALF, COAT_FULLBRIGHT_BLOCK, COAT_FULLBRIGHT_WALL, COAT_INVISIBLE_BLOCK, COAT_INVISIBLE_WALL } from './wld.js';
import { LIGHTED, WALL_LIGHTED, emitterScene, applyEmittedLight } from './light-sources.js';
import { SETS } from './vanilla-sets.js';

const BRIGHTNESS = 1.2;           // Lighting.GlobalBrightness
const CUTOFF = Math.fround(0.0185); // LightMap.cs:128
// LightingEngine.cs:118–128：外扩 28 格，对侧扫线裁去 18 格。
const MARGIN = 28;
const NON_VISIBLE_PADDING = 18;

// LightMap.cs:49–53，LightingEngine.cs:144–208。
const AIR_DECAY = Math.fround(0.91);
const SOLID_DECAY = Math.fround(0.56);
const CRACKED_DECAY = Math.fround(0.8);
const RGB_WATER_DEFAULT = [0.88, 0.96, 1.015];
const RGB_WATER_BY_STYLE = {
  2: [0.94, 0.85, 1.01], 3: [0.84, 0.95, 1.015], 4: [0.9, 0.86, 1.01],
  5: [0.84, 0.99, 1.01], 6: [0.83, 0.93, 0.98], 9: [1, 0.88, 0.84],
  10: [0.83, 1, 1], 12: [0.95, 0.98, 0.85], 13: [0.9, 1, 1.02],
};
const HONEY_DECAY = [0.75, 0.7, 0.6].map(v => Math.fround(Math.fround(v) * AIR_DECAY));

// 微光与普通水共用 Water。水的两个抖动值在播种时选定，两轮扫线共用。
const BLK = { AIR: 0, SOLID: 1, CRACKED: 2, HONEY: 3, WATER_98: 4, WATER_99: 5 };

function decayForScene(scene) {
  const factors = [
    scene.nightVision ? 1.03 : 1,
    scene.blind ? 0.95 : 1,
    scene.blackout ? 0.85 : 1,
    scene.headcovered ? 0.85 : 1,
  ];
  const multiply = (value, factor) => Math.fround(value * Math.fround(factor));
  const air = multiply(factors.reduce(multiply, AIR_DECAY), scene.airLightDecay ?? 1);
  const solid = multiply(factors.reduce(multiply, SOLID_DECAY), scene.solidLightDecay ?? 1);
  const water = RGB_WATER_BY_STYLE[scene.waterStyle] ?? RGB_WATER_DEFAULT;
  return water.map((v, channel) => {
    const base = multiply(AIR_DECAY, v);
    return [air, solid, CRACKED_DECAY, HONEY_DECAY[channel],
      multiply(base, 0.98), multiply(base, 0.99)];
  });
}

function waterMask(x, y) {
  // LightMap.cs:217–231 用 0.98/0.99。查看器用世界坐标固定抖动，平移和分块不会换种子。
  const hash = Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77);
  return (Math.imul(hash ^ (hash >>> 16), 0xc2b2ae3d) >>> 31) ? BLK.WATER_99 : BLK.WATER_98;
}

function blurLine(field, masks, decay, start, last, stride) {
  let carry = 0;
  let stopped = false;
  const end = last + stride;
  for (let i = start; i !== end; i += stride) {
    const seed = field[i];
    if (carry < seed) {
      carry = seed;
      stopped = false;
    } else if (!stopped) {
      // LightMap.cs:113–172：截止后保留原格的微弱种子，等更亮的值重新启动。
      if (carry < CUTOFF) stopped = true;
      else field[i] = carry;
    }
    // 当前格先接收光，再按本格介质衰减，供下一个格子使用。
    if (!stopped) carry = Math.fround(carry * decay[masks[i]]);
  }
}

function blurLight(fields, masks, decays, width, height) {
  // 三个通道独立。每通道按 LightMap.cs:86–109 先扫列（Y），再扫行（X），共两轮。
  const pad = NON_VISIBLE_PADDING;
  for (const [channel, field] of fields.entries()) {
    const decay = decays[channel];
    for (let pass = 0; pass < 2; pass++) {
      for (let x = 0; x < width; x++) {
        const col = x * height;
        blurLine(field, masks, decay, col, col + height - 1 - pad, 1);
        blurLine(field, masks, decay, col + height - 1, col + pad, -1);
      }
      for (let y = 0; y < height; y++) {
        blurLine(field, masks, decay, y, (width - 1 - pad) * height + y, height);
        blurLine(field, masks, decay, (width - 1) * height + y, pad * height + y, -height);
      }
    }
  }
}

// 三档：A = 完全按客户端（洞穴真黑）；B = 提亮（gamma 提亮 + 亮度下限，兼顾对比和可读性）；C = 关光照（贴图原色）
// B 的曲线：out = floor + (1-floor) * light^gamma
export const LIGHT_MODES = { A: { floor: 0, gamma: 1 }, B: { floor: 0.1, gamma: 0.55 }, C: null };
export const MODE_LABEL = { A: '真实光照', B: '提亮', C: '全亮' };

// ---- 天空颜色（Main.cs:65127 SetBackColor → ColorOfTheSkies = bgColorToSet，:65599）----
const clamp255 = (v) => Math.max(0, Math.min(255, Math.round(v)));
// time: 0..54000（dayTime=true 白天）/ 0..32400（夜晚）。返回背景/天光颜色 0..1
function bgColor(time, dayTime) {
  let r = 255, g = 255, b = 255;
  const t = time;
  if (dayTime) {
    if (t < 13500) {                       // 黎明 4:30 → 7:30
      const k = t / 13500;
      r = k * 230 + 25; g = k * 220 + 35; b = k * 220 + 35;
    } else if (t > 45900) {                // 19:30 之后迅速变暗
      const k = 1 - (t / 54000 - 0.85) * 6.6666667;
      r = k * 200 + 35; g = k * 85 + 35; b = k * 135 + 35;
    } else if (t > 37800) {                // 黄昏 18:00 → 19:30
      const k = 1 - (t / 54000 - 0.7) * 6.6666667;
      r = k * 20 + 235; g = k * 135 + 120; b = k * 85 + 170;
    }
  } else if (t < 16200) {                  // 入夜 19:30 → 24:00
    const k = 1 - t / 16200;
    r = k * 30 + 5; g = k * 30 + 5; b = k * 30 + 5;
  } else {                                 // 后半夜 → 黎明
    const k = (t / 32400 - 0.5) * 2;
    r = k * 20 + 5; g = k * 30 + 5; b = k * 30 + 5;
  }
  return [clamp255(r), clamp255(g), clamp255(b)];
}

// tileColor = (R+G+B + R*7)/10 逐通道（Main.cs:64848 ApplyColorOfTheSkiesToTiles）
export function tileColorAt(time, dayTime) {
  const [sr, sg, sb] = bgColor(time, dayTime);
  const R = clamp255((sr + sg + sb + sr * 7) / 10);
  const G = clamp255((sr + sg + sb + sg * 7) / 10);
  const B = clamp255((sr + sg + sb + sb * 7) / 10);
  return [R / 255, G / 255, B / 255];
}

// 0..1 的「游戏内时刻」→ (time, dayTime)
export function clockToGame(hours) {
  const h = ((hours % 24) + 24) % 24;
  if (h >= 4.5 && h < 19.5) return { time: (h - 4.5) / 15 * 54000, dayTime: true };
  const n = (h < 4.5 ? h + 24 : h) - 19.5;   // 0..9
  return { time: n / 9 * 32400, dayTime: false };
}

export { bgColor };

// ---- 天光/环境光（TileLightScanner.ApplySurfaceLight :3150）----
// 能透阳光的墙（含 0=无墙），另外 73、227 是扫描器额外放行的两种。
const SUN_WALL = new Set([0, 21, 318, 106, 317, 107, 138, 140, 141,
  139, 145, 150, 152, 245, 315, 168, 73, 227]);
// 染色玻璃窗（墙 88-92、241）会把天光染色
const STAIN = {
  88: [0.9, 0.15, 0.9], 89: [0.9, 0.9, 0.15],
  90: [0.15, 0.15, 0.9], 91: [0.15, 0.9, 0.15],
  92: [0.9, 0.15, 0.15], 241: [0.9, 0.5, 0],
};
// 逐格环境光（天光/地狱光/染色玻璃）。返回 null = 这格没有环境光。
// 原版不是「每列第一个挡光方块以上都算天光」：要看 worldSurface、背景墙、是否挡阳光、
// 形状（斜坡/半砖会让光从侧面绕进来）和液量。这里按 TileLightScanner.cs:3150 的判定写。
function ambientAt(world, x, y, skyTint, hellTint, scene) {
  const { w, h, tiles: t } = world;
  if (x <= 0 || x >= w - 1 || y <= 0 || y >= h - 1) return null;
  const surface = y <= Math.trunc(world.worldSurface ?? 0);
  const underworld = world.underworldLayer ?? (h - 200);
  if (!surface && y <= underworld) return null;
  const i = x * h + y;
  const f = t.flags[i], type = t.type[i], wall = t.wall[i];
  const coat = t.coat ? t.coat[i] : 0, liquid = t.liquid[i];
  const active = Boolean(f & F_ACTIVE);
  const half = Boolean(t.half ? t.half[i] : (f & F_HALF));
  const slope = t.slope ? t.slope[i] : 0;
  const noSun = TILE_BLOCK_LIGHT[type];
  const hiddenBlock = !scene.showEcho && Boolean(coat & COAT_INVISIBLE_BLOCK);
  const hiddenWall = !scene.showEcho && Boolean(coat & COAT_INVISIBLE_WALL);
  const dryEdges = !t.liquid[i - 1] && !t.liquid[i + 1] && !t.liquid[i - h] && !t.liquid[i + h];
  const open = !active || !noSun || ((slope || half || (surface && hiddenBlock)) && dryEdges);
  const base = surface ? skyTint : hellTint;
  const darken = surface ? 1 - (scene.shimmerDarken ?? 0) : 1;
  const stain = wall === 93
    ? (scene.discoRgb ?? [0.5, 0.5, 0.5]).map((v) => 0.5 + v * 0.2)
    : STAIN[wall];
  if (stain && (!active || half || !noSun) && liquid < 255) {
    return base.map((v, c) => v * stain[c] * darken);
  }
  if (!SUN_WALL.has(wall) && !hiddenWall) return null;
  const allowsWetSun = surface && active && SETS.AllowLightInWater[type];
  if (allowsWetSun || (open && liquid < 200 && (!half || t.liquid[i - 1] < 200))) {
    return darken === 1 ? base : base.map((v) => v * darken);
  }
  if (surface && open && liquid >= 200 && (scene.truffleWaterAlpha ?? 0) > 0) {
    return [0, 0, base[2] * 0.175 * 1.065 * scene.truffleWaterAlpha * darken];
  }
  return null;
}

export function createLighting(world) {
  const W = world.w, H = world.h;
  let skyY = null;                    // 每列第一个挡光方块
  let mode = 'B';
  let curve = LIGHT_MODES.B;
  let skyTint = [1, 1, 1];            // 天光颜色（白天白、黄昏暖、夜晚暗灰）
  let time = 27000, dayTime = true;   // 默认正午

  function setTime(hours) {
    const t = clockToGame(hours);
    time = t.time; dayTime = t.dayTime;
    skyTint = tileColorAt(time, dayTime);
  }
  setTime(12);

  // 实时模式下地形会变，地表线得能重算（否则天空范围/天光一直用开局那一条）
  function refreshSky() { skyY = null; }

  function ensureSky() {
    if (skyY) return;
    skyY = new Int32Array(W);
    for (let x = 0; x < W; x++) {
      let y = 0;
      for (; y < H; y++) {
        const i = x * H + y;
        const f = world.tiles.flags[i];
        if ((f & F_ACTIVE) && !(f & F_INACTIVE) && TILE_BLOCK_LIGHT[world.tiles.type[i]]) break;
      }
      skyY[x] = y;
    }
  }

  // 返回视口 w×h 的光照画布（一格 1px，绘制时放大后 multiply）
  function compute(x0, y0, w, h) {
    const t0 = performance.now();
    ensureSky();
    const GW = w + MARGIN * 2, GH = h + MARGIN * 2;
    const r = new Float32Array(GW * GH);
    const g = new Float32Array(GW * GH);
    const b = new Float32Array(GW * GH);
    const blk = new Uint8Array(GW * GH);
    const fbTile = new Uint8Array(GW * GH);  // 发光涂层（方块）
    const fbWall = new Uint8Array(GW * GH);  // 发光涂层（墙）

    // 场景输入：颜色/亮度相关的原版状态。没有就从默认值走（静态查看器不需要玩家状态）。
    const scene = world.lightingScene ?? {};
    const hell = 0.55 + Math.sin((scene.globalTimeWrappedHourly ?? 0) * 2) * 0.08;
    const hellTint = [hell, hell * 0.6, hell * 0.2];
    const tiles = world.tiles;
    const frames = world.frames ?? tiles.frames;
    const sourceScene = emitterScene(scene, time, dayTime);

    const GX0 = x0 - MARGIN, GY0 = y0 - MARGIN;
    for (let gy = 0; gy < GH; gy++) {
      const wy = GY0 + gy;
      for (let gx = 0; gx < GW; gx++) {
        const wx = GX0 + gx;
        const idx = gx * GH + gy;
        // TileLightScanner.cs:26–53：世界边缘没有光源，介质为 None。
        if (wx <= 0 || wy <= 0 || wx >= W - 1 || wy >= H - 1) continue;
        const i = wx * H + wy;
        const f = tiles.flags[i];
        const type = tiles.type[i];
        const wall = tiles.wall[i];
        const liq = tiles.liquid[i];
        const active = (f & F_ACTIVE) !== 0 && (f & F_INACTIVE) === 0;

        // 1) 环境光（天光/地狱光/染色玻璃）。不是「地表以上一整片」：要看背景墙与形状。
        const amb = ambientAt(world, wx, wy, skyTint, hellTint, scene);
        if (amb) { r[idx] = amb[0]; g[idx] = amb[1]; b[idx] = amb[2]; }

        // 液种：0 水 1 岩浆 2 蜂蜜 3 微光（微光按水算衰减）
        const kind = (f & F_SHIMMER) ? 3 : Math.max(0, ((f >> F_LIQUID_SHIFT) & 3) - 1);

        // 2–3) 原版自发光规则按墙 → 方块 → 液体执行，普通格跳过规则查询。
        if (((f & F_ACTIVE) && LIGHTED[type]) || WALL_LIGHTED[wall] || (liq > 0 && (kind === 1 || kind === 3))) {
          applyEmittedLight(world, frames, sourceScene, wx, wy, i, kind, r, g, b, idx);
        }

        // TileLightScanner.cs:66–84、:152：先判固体（只排除斜坡），再判深液。
        const coat = tiles.coat ? tiles.coat[i] : 0;
        const slope = tiles.slope ? tiles.slope[i] : 0;
        const blocksLight = active && !!TILE_BLOCK_LIGHT[type]
          && (!(coat & COAT_INVISIBLE_BLOCK) || scene.showEcho);
        if (blocksLight && type !== 131 && !(f & F_INACTIVE) && slope === 0) {
          blk[idx] = SETS.CrackedBricks[type] ? BLK.CRACKED : BLK.SOLID;
        } else if (liq > 128 && kind !== 1) {
          blk[idx] = kind === 2 ? BLK.HONEY : waterMask(wx, wy);
        }

        // 5) 发光涂层只影响该图元自己的颜色，不进光场（由 tex.js 单独上色），
        //    否则一块发光方块会把背后的墙一起点亮。
        fbTile[idx] = (active && (coat & COAT_FULLBRIGHT_BLOCK)) ? 1 : 0;
        fbWall[idx] = (wall > 0 && (coat & COAT_FULLBRIGHT_WALL)) ? 1 : 0;
      }
    }

    blurLight([r, g, b], blk, decayForScene(scene), GW, GH);

    // 输出：先乘原值再截断（Lighting.cs:228 的顺序），不要先量化再乘。
    // B 模式是提亮档：0.1 下限 + gamma 0.55。
    const d = new Uint8ClampedArray(w * h * 4);
    const fbT = new Uint8Array(w * h);
    const fbW = new Uint8Array(w * h);
    const brightness = scene.blind ? 1 : BRIGHTNESS;
    const f0 = curve ? curve.floor : 0, gm = curve ? curve.gamma : 1;
    const toByte = (v) => {
      const lv = curve ? f0 + (1 - f0) * Math.pow(Math.min(1, v), gm) : v;
      return Math.min(255, Math.trunc(lv * brightness * 255));
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (x + MARGIN) * GH + (y + MARGIN);
        const k = y * w + x;
        const o = k * 4;
        d[o] = toByte(r[i]);
        d[o + 1] = toByte(g[i]);
        d[o + 2] = toByte(b[i]);
        d[o + 3] = 255;
        fbT[k] = fbTile[i];
        fbW[k] = fbWall[i];
      }
    }
    // 浏览器里再包一层画布（Node 里没有 document，直接给像素缓冲）
    let canvas = null;
    if (typeof document !== 'undefined') {
      canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      const img = ctx.createImageData(w, h);
      img.data.set(d);
      ctx.putImageData(img, 0, 0);
    }
    // 未提亮的原始光照画布：给深度背景用。Main.cs:54354 原版背景色 = 图集 ×
    // Lighting.GetColor（不做 gamma/下限提亮），用提亮后的值会把洞穴背景冲成灰。
    let rawCanvas = null;
    if (typeof document !== 'undefined') {
      rawCanvas = document.createElement('canvas');
      rawCanvas.width = w; rawCanvas.height = h;
      const rctx = rawCanvas.getContext('2d');
      const rimg = rctx.createImageData(w, h);
      const rd = rimg.data;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (x + MARGIN) * GH + (y + MARGIN);
          const o = (y * w + x) * 4;
          rd[o] = Math.min(255, Math.trunc(r[i] * brightness * 255));
          rd[o + 1] = Math.min(255, Math.trunc(g[i] * brightness * 255));
          rd[o + 2] = Math.min(255, Math.trunc(b[i] * brightness * 255));
          rd[o + 3] = 255;
        }
      }
      rctx.putImageData(rimg, 0, 0);
    }

    // 逐像素取 max 通道，给水面高光等需要「这格有多亮」的地方用。
    // 之前按 16 像素步进采样是错的：w/h 单位本来就是「格」（一格一像素），
    // 那样会把 16 格当成一格，水面亮度整片串味。
    const cw = w, chh = h;
    const cell = new Uint8Array(cw * chh);
    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        const o = (py * w + px) * 4;
        cell[py * cw + px] = Math.max(d[o], d[o + 1], d[o + 2]);
      }
    }
    return { canvas, rawCanvas, px: d, ms: performance.now() - t0, cell, cw, chh, fbTile: fbT, fbWall: fbW };
  }

  return {
    compute,
    get mode() { return mode; },
    setMode(m) { mode = m; curve = LIGHT_MODES[m] ?? LIGHT_MODES.A; },
    get enabled() { return mode !== 'C'; },
    setTime,
    get skyTint() { return skyTint; },
    ensureSky,
    refreshSky,
    columnSky(x) { ensureSky(); return skyY[x]; },
  };
}
