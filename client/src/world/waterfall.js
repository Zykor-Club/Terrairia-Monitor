// WaterfallManager.cs:143–251、325–1045。步进只操作世界坐标，绘制端消费原图的子矩形。
import { F_ACTIVE, F_HALF, F_INACTIVE, F_LIQUID_SHIFT, F_SHIMMER, F_SLOPE_SHIFT, COAT_INVISIBLE_WALL } from './wld.js';
import { MAIN, SETS } from './vanilla-sets.js';
import { computeLiquid, DEFAULT_OPACITY } from './liquid.js';
import { visualTicks, shimmerBaseColor, shimmerGlitterColor } from './shimmer.js';

const ASSET_BASE = new URL('../../assets/waterfall/', import.meta.url);
const TILE = 16, STRIDE = 32, DISTANCE = 100, SOURCE_LIMIT = 1000, CHUNK = 64;
const RAIN = new Set([11, 22, 26]);
const SLOW = new Set([1, 14, 25]);
export const WATERFALL_STYLES = { 0: 0, 1: 1, 14: 14, 25: 25 };
const sheets = new Map(), pending = new Set(), missing = new Set(), tints = new Map();
let dirty = false;
let makeCanvas = (w, h) => {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
};

export function configureWaterfalls({ canvasFactory, images } = {}) {
  if (canvasFactory) makeCanvas = canvasFactory;
  if (images) {
    tints.clear();
    for (const [key, image] of Object.entries(images)) {
      sheets.set(Number(key), image);
      missing.delete(Number(key));
    }
  }
}

export function consumeWaterfallDirty() {
  const changed = dirty;
  dirty = false;
  return changed;
}

function sheet(style) {
  if (sheets.has(style)) return sheets.get(style);
  if (pending.has(style) || missing.has(style) || typeof Image !== 'function') return null;
  pending.add(style);
  const image = new Image();
  image.onload = () => { sheets.set(style, image); pending.delete(style); dirty = true; };
  image.onerror = () => { pending.delete(style); missing.add(style); };
  try { image.src = new URL(style + '.png', ASSET_BASE).href; }
  catch { image.onerror(); }
  return null;
}

export function preloadWaterfalls() {
  for (const style of Object.values(WATERFALL_STYLES)) sheet(style);
}

function tileIndex(world, x, y) {
  return x >= 0 && y >= 0 && x < world.w && y < world.h ? x * world.h + y : -1;
}

function readTile(world, x, y) {
  const i = tileIndex(world, x, y);
  if (i < 0) return null;
  const { flags, type, liquid, slope, wall, coat } = world.tiles;
  const f = flags[i];
  return { active: Boolean(f & F_ACTIVE), actuated: Boolean(f & F_INACTIVE), half: Boolean(f & F_HALF),
    type: type[i], slope: slope?.[i] ?? ((f >> F_SLOPE_SHIFT) & 3), liquid: liquid[i],
    wall: wall?.[i] ?? 0, echo: Boolean(coat?.[i] & COAT_INVISIBLE_WALL), flags: f };
}

function solid(t, duringDraw = true) {
  return t.active && !t.actuated && !t.half && !t.slope && (!duringDraw || t.type !== 546)
    && MAIN.tileSolid[t.type] && !MAIN.tileSolidTop[t.type];
}

const topSlope = t => t.slope === 1 || t.slope === 2;
const bottomSlope = t => t.slope === 3 || t.slope === 4;

function liquidStyle(t) {
  if (!t.liquid) return 0;
  if (t.flags & F_SHIMMER) return 25;
  const kind = (t.flags >> F_LIQUID_SHIFT) & 3;
  return kind === 2 ? 1 : kind === 3 ? 14 : 0;
}

// FindWaterfalls 的水平方向排水口；按原版岩浆、蜂蜜、微光的优先级归类。
export function waterfallSourceAt(world, x, y, rainEnabled = true) {
  if (x < 1 || y < 1 || x >= world.w - 1 || y >= world.h - 1) return null;
  const index = x * world.h + y;
  const { flags, type } = world.tiles;
  const f = flags[index], id = type[index];
  if (!(f & F_ACTIVE)) return null;
  if (f & F_HALF) {
    const above = readTile(world, x, y - 1);
    if (above.liquid < 16 || solid(above, false)) {
      const left = readTile(world, x - 1, y), right = readTile(world, x + 1, y);
      const drains = t => !t.liquid && !t.slope && !solid(t, false);
      if ((left.liquid > 160 || right.liquid > 160) && (drains(left) || drains(right))) {
        const styles = [liquidStyle(above), liquidStyle(right), liquidStyle(left)];
        return { x, y, style: [1, 14, 25].find(v => styles.includes(v)) ?? 0 };
      }
    }
  }
  if (!rainEnabled) return null;
  const rain = id === 196 ? 11 : id === 460 ? 22 : id === 717 ? 26 : 0;
  if (!rain) return null;
  const below = readTile(world, x, y + 1);
  return !below.liquid && !below.slope && !solid(below, false) ? { x, y: y + 1, style: rain } : null;
}

export function findWaterfalls(world, x0, y0, x1, y1, limit = SOURCE_LIMIT, rain = true) {
  const sources = [];
  const left = Math.max(1, Math.floor(x0)), right = Math.min(world.w - 2, Math.ceil(x1));
  const top = Math.max(1, Math.floor(y0)), bottom = Math.min(world.h - 2, Math.ceil(y1));
  for (let x = left; x <= right && sources.length < limit; x++) {
    for (let y = top; y <= bottom && sources.length < limit; y++) {
      const source = waterfallSourceAt(world, x, y, rain);
      if (source) sources.push(source);
    }
  }
  return sources;
}

const frameTick = ms => Math.max(0, Math.floor(ms * 60 / 1000 + 1e-8));
export function waterfallFrame(now, style) {
  return Math.floor(frameTick(now) / (SLOW.has(style) ? 7 : 3)) % 16;
}

export function waterfallAlpha(style, tile, y, surface, step, distance, alpha = 1, echo = false) {
  const wall = tile.wall && (echo || (tile.wall !== 318 && !tile.echo));
  const base = style === 1 ? 1 : style === 14 ? 0.8 : style === 25 ? 0.75
    : alpha * (wall || !(y < surface) ? 0.6 : 1);
  return base * Math.min(1, Math.max(0, (distance - step) / 10));
}

// WaterfallManager.cs:989–1028：只有岩浆、彩虹砖、宝石砖改光色，水与蜂蜜沿用光场 RGB。
export function waterfallRGB(style, rgb, tick) {
  if (style === 1) return rgb.map(channel => Math.max(190, channel));
  if (style === 2) {
    const hue = (tick * 7 % 1530) / 255;
    const x = Math.round(255 * (1 - Math.abs(hue % 2 - 1)));
    return [[255, x, 0], [x, 255, 0], [0, 255, x], [0, x, 255], [x, 0, 255], [255, 0, x]][Math.floor(hue)];
  }
  return style >= 15 && style <= 21 ? [255, 255, 255] : rgb;
}

// 原版把 alpha 乘入 RGBA，再转整数字节。Canvas 提交时需要还原成直通道色。
export function waterfallPremultiplied(style, rgb, tick, opacity) {
  return [...waterfallRGB(style, rgb, tick).map(v => Math.trunc(Math.max(0, Math.min(255, v)) * opacity)),
    Math.trunc(255 * opacity)];
}

function traceRain(world, src, distance) {
  const commands = [];
  const length = Math.floor(distance / (src.style === 22 ? 2 : 4));
  const above = readTile(world, src.x, src.y - 1);
  let dy = above?.active && bottomSlope(above) ? -16 : 0, height = 16;
  for (let step = 0; step < length && src.y + step < world.h; step++) {
    const y = src.y + step, tile = readTile(world, src.x, y);
    if (step && tile.liquid) {
      const clip = Math.floor(16 * tile.liquid / 255) & 0xfe;
      if (clip >= 15) break;
      height -= clip;
    }
    if (height <= 0) break;
    for (const back of src.style === 22 ? [false] : [true, false]) {
      const style = back ? src.style + 1 : src.style;
      const a = src.style === 26 ? (back ? 0.4 : 0.9) * (127 / 255) : back ? 0.3 : 0.6;
      commands.push({ style, rain: src.style, back, x: src.x, y, dx: src.x * 16 + Number(y % 2 === 0),
        dy: y * 16 + dy, sx: 0, sy: 0, w: 16, h: height, alpha: a * Math.min(1, (length - step) / 8) });
    }
    if (step && solid(tile)) break;
  }
  return { cmds: commands, drop: Math.floor(commands.length / (src.style === 22 ? 1 : 2)), end: { x: src.x, y: src.y } };
}

export function traceWaterfall(world, src, maxSteps = DISTANCE, { style: waterStyle = 0, alpha = 1, echo = false, poolSurfaces } = {}) {
  if (RAIN.has(src.style)) return traceRain(world, src, maxSteps);
  const cmds = [];
  const slow = SLOW.has(src.style);
  let x = src.x, y = src.y, style = src.style || waterStyle, distance = maxSteps;
  let direction = 0, previousDirection = 0, previousSide = 0, previousDown = 0, previousSlope = 0, turns = 0;
  let offsetY = 0, drop = 0, previous;
  for (let step = 0; step < distance && turns < 2; step++) {
    const t = readTile(world, x, y), below = readTile(world, x, y + 1);
    const left = readTile(world, x - 1, y), right = readTile(world, x + 1, y);
    if (!t || !left || !right || !below || (solid(t) && !SETS.Platforms[t.type])) break;
    if (solid(below) && !t.half) offsetY = 8;
    else if (previousDown) offsetY = 0;
    const oldDirection = previousDirection;
    let side = 0, down = 0, slope = 0;
    if (topSlope(below) && !t.half && below.type !== 19) {
      direction = previousDirection = slope = side = below.slope === 1 ? 1 : -1;
      down = 1;
    } else if ((!solid(below) && !bottomSlope(below) && !t.half) || (!below.active && !t.half)) {
      turns = 0;
      down = 1;
    } else if ((solid(left) || topSlope(left) || left.liquid > 0) && !solid(right) && !right.liquid) {
      if (direction === -1) turns++;
      direction = side = 1;
    } else if ((solid(right) || topSlope(right) || right.liquid > 0) && !solid(left) && !left.liquid) {
      if (direction === 1) turns++;
      direction = side = -1;
    } else if (((!solid(right) && !topSlope(t)) || !right.liquid) && !solid(left) && !topSlope(t) && !left.liquid) {
      side = direction;
    } else {
      turns++;
    }
    if (turns >= 2) { direction *= -1; side *= -1; }

    if (!slow) {
      const type = t.active ? t.type : below.active ? below.type : -1;
      if (type === 160) style = 2;
      else if (type >= 262 && type <= 268) style = 15 + type - 262;
    }
    const op = waterfallAlpha(style, t, y, world.worldSurface, step, distance, alpha, echo);
    const crop = Math.floor(t.liquid / 16);
    const waterOpacity = style === 0 ? DEFAULT_OPACITY[0] * alpha * Math.min(1, (distance - step) / 10) : null;
    const current = { style, x, y, alpha: op, waterOpacity };
    const changed = previous && previous.style !== style;
    const put = (role, dx, dy, sx, sy, w, h, flip, inherit = false, oldStyle = false) => {
      if (h <= 0) return;
      const color = inherit && previous ? previous : current;
      cmds.push({ role, style: oldStyle && previous ? previous.style : style, slow, x, y, step, direction,
        dx: x * TILE + dx, dy: y * TILE + dy, sx, sy, w, h, flip, alpha: op, color });
    };
    const corner = (role, direction, dy, height, inherit = false) => {
      const flip = direction === 1;
      put(role, flip ? -16 : 0, dy, 0, 24, 32, height, flip, inherit, inherit);
    };

    // 最后一段与 LiquidRenderer 的真实源框相接。liquid/16 是原版瀑布的裁剪值，
    // 会与邻居整形后的可见液面相差数像素。无可见池面的格维持原裁剪。
    if (poolSurfaces && previousDown && !previousSlope && !t.half && t.liquid && liquidStyle(t) === style) {
      const key = x * world.h + y;
      if (!poolSurfaces.has(key)) {
        const pool = computeLiquid(world, x - 12, y - 12, 25, 25).find(L => L.x === x && L.y === y);
        const sameLiquid = pool && [0, 1, 14, 25][pool.type] === style;
        poolSurfaces.set(key, sameLiquid ? pool.oy : null);
      }
      const surface = poolSurfaces.get(key);
      if (surface != null) {
        corner('pool-join', direction === -1 ? -1 : 1, 0, Math.min(TILE, surface + 1));
        cmds.at(-1).poolSurface = surface;
        break;
      }
    }

    // :733–822。第一次进入坡面、坡尾出水、落地和水平转竖直使用不同拼接片。
    if (slope && direction !== oldDirection) corner('slope-join', oldDirection, 14, 14 - crop);
    if (previousSlope && !side && down) {
      put('slope-tail', 0, offsetY + 8, 0, 0, 16, 8 - crop, direction === 1, changed && direction === 1);
    }
    if (offsetY === 8 && previousDown && !previousSlope) {
      corner('landing', previousDirection === -1 ? -1 : 1, 0, 8, changed);
    }
    if (slope && !previousSide) corner('slope-entry', oldDirection, 0, 16 - crop, changed);
    if (down && !slope && !previousSlope) {
      if (previousDown) corner('shaft', direction === -1 ? -1 : 1, 0, 16 - crop, changed);
      else put('mouth', 0, offsetY, 0, 0, 16, 16 - crop, direction !== -1);
    } else if (side && (!t.liquid || t.half)) {
      if (slope) {
        offsetY = 8;
        for (let col = 0; col < 8; col++) {
          const line = slope === 1 ? col : 7 - col;
          const shift = !previousSide && line < 2 ? 4 : line * 2;
          put('slope-strip', col * 2, offsetY + shift, 30 - line * 2, 0, 2, 8, true);
        }
      } else {
        const height = SETS.BlocksWaterDrawingBehindSelf[t.type] || SETS.BlocksWaterDrawingBehindSelf[below.type] ? 8 : 16;
        put('run', 0, offsetY, 16, 0, 16, height, side > 0);
      }
    } else if (!side && !down && (!t.liquid || t.half)) {
      put('end', 0, offsetY, 16, 0, 16, 16, false);
    }

    if ((t.liquid && !t.half) || (!side && !down)) break;
    previousDown = down;
    previousDirection = direction;
    previousSide = side;
    previousSlope = slope;
    previous = current;
    x += side;
    y += down;
    drop += down;
    if ([left, right, below].some(v => v.active && (v.type === 189 || v.type === 196))) {
      distance = Math.floor(40 * world.w / 4200);
    }
  }
  return { cmds, drop, end: { x, y } };
}

function rainSourceX(piece, tick) {
  const { x, rain, back } = piece;
  const oddOffset = x % 2 === 0 ? back ? 2 : 3 : 0;
  const phase = rain === 22 ? Math.floor(tick / 4)
    : rain === 26 ? back ? -Math.floor(tick / 4) : Math.ceil(tick / 2)
      : back ? -Math.floor(tick / 3) : tick;
  return ((phase + oddOffset) % 8 + 8) % 8 * 18;
}

function sourceOffset(piece, tick) {
  return piece.rain ? rainSourceX(piece, tick) : Math.floor(tick / (piece.slow ? 7 : 3)) % 16 * STRIDE;
}

const rainSprites = new WeakMap();
function rainStreakSprite(image, style) {
  const backgroundAlpha = style === 11 ? 25 : style === 12 ? 51 : 0;
  if (!backgroundAlpha) return image;
  if (rainSprites.has(image)) return rainSprites.get(image);
  const sprite = makeCanvas(image.width, image.height);
  const ctx = sprite.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, sprite.width, sprite.height);
  // 11/12 的雨丝之间也有 25/51 alpha。相邻雨云共画时去掉底纹，保留雨滴纹素。
  for (let i = 3; i < pixels.data.length; i += 4) {
    if (pixels.data[i] <= backgroundAlpha) pixels.data[i] = 0;
  }
  ctx.putImageData(pixels, 0, 0);
  rainSprites.set(image, sprite);
  return sprite;
}

function tintFor(image, offset, rgb) {
  const rr = rgb.map(value => Math.round(Math.max(0, Math.min(255, value)) * 63 / 255));
  if (rr.every(v => v === 63)) return { image, offset };
  const key = rr.join(',') + '/' + offset;
  let entries = tints.get(image);
  if (!entries) tints.set(image, entries = new Map());
  if (entries.has(key)) return { image: entries.get(key), offset: 0 };
  const c = makeCanvas(Math.min(STRIDE, image.width - offset), image.height);
  const g = c.getContext('2d');
  g.drawImage(image, offset, 0, c.width, c.height, 0, 0, c.width, c.height);
  const pixels = g.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    for (let ch = 0; ch < 3; ch++) pixels.data[i + ch] *= rr[ch] / 63;
  }
  g.putImageData(pixels, 0, 0);
  entries.set(key, c);
  if (entries.size > 192) entries.delete(entries.keys().next().value);
  return { image: c, offset: 0 };
}

const shimmerPixels = new WeakMap();

function paintShimmer(image, piece, sx, tick, sparkle) {
  let atlas = shimmerPixels.get(image);
  if (!atlas) {
    const cv = makeCanvas(image.width, image.height);
    const g = cv.getContext('2d');
    g.drawImage(image, 0, 0);
    atlas = g.getImageData(0, 0, cv.width, cv.height).data;
    shimmerPixels.set(image, atlas);
  }
  const { w, h, x, y } = piece;
  const cv = makeCanvas(w, h), g = cv.getContext('2d'), pixels = g.createImageData(w, h);
  const vertices = [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]].map(([gx, gy]) =>
    sparkle ? shimmerGlitterColor(true, gx, gy, tick) : shimmerBaseColor(gx, gy, tick));
  const sourceY = piece.sy + (sparkle ? 42 : 0);
  for (let j = 0; j < h; j++) {
    const v = (j + 0.5) / h;
    for (let i = 0; i < w; i++) {
      const u = (i + 0.5) / w;
      const col = piece.flip ? w - 1 - i : i;
      const at = ((sourceY + j) * image.width + sx + col) * 4;
      const a = atlas[at + 3];
      if (!a) continue;
      const dest = (j * w + i) * 4;
      for (let c = 0; c < 3; c++) {
        const c0 = vertices[0][c] * (1 - u) + vertices[1][c] * u;
        const c1 = vertices[2][c] * (1 - u) + vertices[3][c] * u;
        pixels.data[dest + c] = atlas[at + c] * (c0 * (1 - v) + c1 * v) / 255;
      }
      // 闪点固定 0.5。Canvas 的 lighter 用 alpha 表达原版 alpha=0 顶点的 RGB 强度。
      pixels.data[dest + 3] = a * (sparkle ? 0.5 : 1);
    }
  }
  g.putImageData(pixels, 0, 0);
  return cv;
}

function intersects(piece, left, top, right, bottom) {
  return piece.dx < right && piece.dy < bottom && piece.dx + piece.w > left && piece.dy + piece.h > top;
}

export function drawWaterfalls(ctx, world, x0, y0, x1, y1, now, options = {}) {
  if (options.enabled === false) return 0;
  const { lightAt, lightRGBAt, waterRGBAt, poolTopAt, sourceOptions, maxSteps, limit, drawnSources, rain = false } = options;
  const sources = options.pieces ? null : options.sources ??
    findWaterfalls(world, x0 - DISTANCE, y0 - DISTANCE, x1 + DISTANCE, y1 + 20, limit, rain);
  const pieces = options.pieces ?? sources.flatMap(src => traceWaterfall(world, src, maxSteps, sourceOptions).cmds);
  const tick = frameTick(now), visual = visualTicks(now);
  const left = x0 * TILE, top = y0 * TILE, right = x1 * TILE, bottom = y1 * TILE;
  let count = 0;
  const transform = ctx.getTransform();
  const { a, b, c, d, e, f } = transform;
  const snap = a > 0 && d > 0 && !b && !c;
  const snapX = x => (Math.round(x * a + e) - e) / a;
  const snapY = y => (Math.round(y * d + f) - f) / d;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  for (const p of pieces) {
    if (!intersects(p, left, top, right, bottom) || (p.rain && !rain)) continue;
    const original = sheet(p.style);
    const img = original ?? (!p.rain && !SLOW.has(p.style) ? sheet(0) : null);
    if (!img) continue;
    const frameX = sourceOffset(p, tick);
    const sx = frameX + p.sx;
    if (sx + p.w > img.width || p.sy + p.h > img.height) continue;
    let dx = p.dx / TILE, dy = p.dy / TILE, w = p.w / TILE, h = p.h / TILE;
    // 竖柱各段共用同一条设备像素边界，避免分数位姿下独立采样或叠画。
    let drawHeight = p.h;
    if (snap && (p.role === 'shaft' || p.role === 'mouth' || p.role === 'pool-join')) {
      const right = snapX(dx + w);
      const poolTop = p.poolSurface == null ? null : poolTopAt?.(p.x, p.y, p.poolSurface);
      const bottom = snapY(poolTop ?? dy + (p.poolSurface ?? p.h) / TILE);
      if (p.poolSurface != null) drawHeight = Math.max(1, p.poolSurface);
      dx = snapX(dx); dy = snapY(dy);
      w = right - dx; h = bottom - dy;
      if (w <= 0 || h <= 0) continue;
    }
    if (p.style === 25) {
      ctx.globalAlpha = p.alpha;
      ctx.drawImage(paintShimmer(img, p, sx, visual, false), dx, dy, w, h);
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(paintShimmer(img, p, sx, visual, true), dx, dy, w, h);
      ctx.globalCompositeOperation = 'source-over';
    } else {
      const lightX = p.color?.x ?? p.x, lightY = p.color?.y ?? p.y;
      const gray = lightRGBAt ? 255 : (lightAt?.(lightX, lightY) ?? 1) * 255;
      // 普通水的图集柱心与静水颜色相同。查看器采用同一份原始光场和静水不透明度。
      const matchWater = !p.rain && p.style === 0 && waterRGBAt && p.color?.waterOpacity != null;
      const lightRGB = matchWater ? waterRGBAt : lightRGBAt;
      const rgb = p.rain === 26 ? [255, 255, 255] : lightRGB?.(lightX, lightY) ?? [gray, gray, gray];
      const opacity = matchWater ? p.color.waterOpacity : p.color?.alpha ?? p.alpha;
      // 坡尾可换贴图但继承前一格已算好的颜色（:765–771）。
      const rgba = p.rain ? null : waterfallPremultiplied(p.color?.style ?? p.style, rgb, tick, opacity);
      if (rgba && !rgba[3]) continue;
      const color = rgba ? rgba.slice(0, 3).map(channel => channel * 255 / rgba[3]) : rgb;
      ctx.globalAlpha = rgba ? rgba[3] / 255 : opacity;
      const sprite = p.rain ? rainStreakSprite(img, p.style) : img;
      const colored = tintFor(sprite, frameX, color);
      if (p.flip) {
        ctx.save();
        ctx.translate(dx + w, dy);
        ctx.scale(-1, 1);
        ctx.drawImage(colored.image, colored.offset + p.sx, p.sy, p.w, drawHeight, 0, 0, w, h);
        ctx.restore();
      } else {
        ctx.drawImage(colored.image, colored.offset + p.sx, p.sy, p.w, drawHeight, dx, dy, w, h);
      }
    }
    if (!p.rain && p.source != null) drawnSources?.add(p.source);
    count++;
  }
  ctx.restore();
  return count;
}

function coveredBlocks(pieces, x0, y0, x1, y1) {
  const blocks = new Set(), span = CHUNK * TILE;
  for (const p of pieces) {
    const left = Math.max(p.dx, x0), top = Math.max(p.dy, y0);
    const right = Math.min(p.dx + p.w, x1), bottom = Math.min(p.dy + p.h, y1);
    for (let x = Math.floor(left / span); x < Math.ceil(right / span); x++) {
      for (let y = Math.floor(top / span); y < Math.ceil(bottom / span); y++) blocks.add(x + ',' + y);
    }
  }
  return blocks;
}

export function createWaterfallPlanner(world, { rain = false } = {}) {
  let cached, visible;

  function forChunks(cx0, cy0, cx1, cy1, echo) {
    const key = [cx0, cy0, cx1, cy1, echo].join(',');
    if (cached?.key === key) return cached;
    const x0 = cx0 * CHUNK, y0 = cy0 * CHUNK, x1 = (cx1 + 1) * CHUNK, y1 = (cy1 + 1) * CHUNK;
    const sources = findWaterfalls(world, x0 - DISTANCE, y0 - DISTANCE, x1 + DISTANCE, y1 + 20, SOURCE_LIMIT, rain);
    const pieces = [], poolSurfaces = new Map();
    const left = x0 * TILE, top = y0 * TILE, right = x1 * TILE, bottom = y1 * TILE;
    for (const src of sources) {
      for (const p of traceWaterfall(world, src, DISTANCE, { echo, poolSurfaces }).cmds) {
        if (!intersects(p, left, top, right, bottom)) continue;
        if (!p.rain) p.source = src.x * world.h + src.y;
        pieces.push(p);
      }
    }
    cached = { key, pieces, blocks: coveredBlocks(pieces, left, top, right, bottom) };
    return cached;
  }

  return {
    invalidate() { cached = visible = null; },
    forChunks,
    forView(coverage, cam, viewW, viewH, echo) {
      const full = forChunks(coverage.x0, coverage.y0, coverage.x1, coverage.y1, echo);
      const left = cam.x * TILE, top = cam.y * TILE;
      const right = (cam.x + viewW / cam.z) * TILE, bottom = (cam.y + viewH / cam.z) * TILE;
      const key = [full.key, left, top, right, bottom].join(',');
      if (visible?.key === key) return visible;
      const pieces = full.pieces.filter(p => intersects(p, left, top, right, bottom));
      visible = { key, pieces, blocks: coveredBlocks(pieces, left, top, right, bottom), candidates: full.pieces.length };
      return visible;
    },
  };
}
