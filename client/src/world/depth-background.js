// Terraria 1.4.6.1 Main.DrawBackground（Main.cs:54243）与 DrawUnderworldBackground 的深度层。
//
// 原版的地下背景不是整屏贴图，而是把 128 宽的图集按 16×16 逐格铺开：
//   DrawBackground_DirtBackground      Main.cs:54850  泥土  background[2]
//   DrawBackground_DrawRockLayer       Main.cs:54547  石头  background[3]
//   DrawBackground_DrawMagmaTransition Main.cs:54791  衔接  background[6]（16 px 高，3 帧动画）
//   DrawBackground_DrawMagmaLayer      Main.cs:54302  岩浆  background[125]（默认地狱样式，第 3 帧组）
//   DrawBackground_DrawUnderworldBlackBox Main.cs:54829 地狱黑框
// 逐格颜色 = 图集 × Lighting.GetColor(x,y)（Main.cs:54354），全黑的格直接跳过。
// 我们用「图集平铺 + 乘原始光照画布」等价实现：光照画布 1 格 1 像素，最近邻放大后
// 就是逐格常量色，乘法规避了逐格构造渐变色的开销。
import { backgroundCamera } from './background.js';
import { COAT_INVISIBLE_WALL, F_ACTIVE } from './wld.js';
import { SETS } from './vanilla-sets.js';

const ASSETS = new URL('../../assets/', import.meta.url);
const PERIOD = 96;               // 图集 128 宽去掉两侧各 16 px 的循环边距 = 6 格
const MARGIN = 16;               // Main.cs:54863
const HELL_OFFSETS = [0, 175, 100, 75, 0];
// Main.cs:10866–10881 / 56621–56665。无墙（0）也是通光格。
const WALL_LIGHT = new Set([0, 21, 318, 106, 317, 107, 138, 140, 141, 139, 145, 150, 152, 245, 315, 168]);
const clamp01 = n => Math.max(0, Math.min(1, n));
const mod = (n, period) => ((n % period) + period) % period;
const buffer = (w, h) => {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  return canvas.getContext('2d');
};

// SceneMetrics.cs:603–620、699。存档查看器在相机周围采样自然地块和对应墙体。
const BIOMES = {
  snow: [new Set([147,148,161,162,163,164,200]), new Set([40,71])],
  jungle: [new Set([60,61,62,74,225,226]), new Set([64,204,205,206,207])],
  desert: [new Set([53,112,116,234,396,397,398,399,400,401,402,403]),
    new Set([187,216,217,218,219,220,221,222,223,275,304,305,306,307,308,309,310])],
  corrupt: [SETS.CorruptBiomeSight, new Set([3,69,188,189,190,191,217,220,305,309])],
  crimson: [SETS.CrimsonBiomeSight, new Set([83,192,193,194,195,218,221,306,308])],
  hallow: [SETS.HallowBiomeSight, new Set([28,70,200,201,202,203,219,222,307,310])],
  mushroom: [new Set([70,71,72,528]), new Set([80])],
};
const SURVEY = Object.entries(BIOMES).map(([key, [tiles, walls]]) => [
  key, tiles instanceof Set ? type => tiles.has(type) : type => tiles[type], walls,
]);
const CAVE_GRID = 32;
const CAVE_PAIRS = {
  forest: [2,3], snow: [33,32], jungle: [147,149], desert: [122,124],
  mushroom: [63,65], corrupt: [67,193], crimson: [67,188], hallow: [67,197],
  'snow-corrupt': [33,200], 'snow-crimson': [33,201], 'snow-hallow': [33,203],
};
const EVIL_VARIANTS = { corrupt: 4, crimson: 5, hallow: 3, 'snow-crimson': 2, 'snow-hallow': 4 };

export function createUndergroundStyles(world, rock, magma) {
  const cache = new Map();
  function sample(x, y, now) {
    const { w, h, tiles } = world;
    if (!tiles?.type || !tiles?.wall) return 'forest';
    const key = x + ',' + y;
    const entry = cache.get(key);
    if (entry && now < entry.until) return entry.kind;
    const counts = Object.fromEntries(SURVEY.map(([id]) => [id, 0]));
    let n = 0;
    for (let gx = Math.max(0, x - 26); gx < Math.min(w, x + 27); gx += 2) {
      for (let gy = Math.max(0, y - 21); gy < Math.min(h, y + 22); gy += 2) {
        const i = gx * h + gy, active = tiles.flags[i] & F_ACTIVE;
        n++;
        for (const [id, matches, walls] of SURVEY) {
          if (active && matches(tiles.type[i])) counts[id]++;
          else if (walls.has(tiles.wall[i])) counts[id] += 0.75;
        }
      }
    }
    // Main.cs:55480–55564 的优先级和深度限制。阈值按较小的采样窗口比例化。
    const strong = id => counts[id] >= Math.max(6, n * (id === 'desert' ? 0.30 : 0.18));
    const snow = strong('snow') && y < h - 325;
    const jungle = strong('jungle') && (!snow || counts.jungle > counts.snow);
    let kind = jungle ? 'jungle' : snow ? 'snow' : strong('desert') ? 'desert' : 'forest';
    if (y > rock + 60 && y < magma - 60) {
      const evil = ['corrupt', 'crimson', 'hallow'].reduce((a, b) => counts[b] > counts[a] ? b : a);
      if (strong(evil)) kind = snow ? 'snow-' + evil : evil;
    }
    if (strong('mushroom')) kind = 'mushroom';
    cache.set(key, { kind, until: now + 750 });
    if (cache.size > 128) cache.delete(cache.keys().next().value);
    return kind;
  }

  return (cx, cy, now = 0) => {
    const x = Math.floor(cx / CAVE_GRID) * CAVE_GRID, y = Math.floor(cy / CAVE_GRID) * CAVE_GRID;
    const u = (cx - x) / CAVE_GRID, v = (cy - y) / CAVE_GRID, mix = new Map();
    for (const [dx, dy, weight] of [[0,0,(1-u)*(1-v)], [1,0,u*(1-v)], [0,1,(1-u)*v], [1,1,u*v]]) {
      if (!weight) continue;
      const kind = sample(x + dx * CAVE_GRID, y + dy * CAVE_GRID, now);
      mix.set(kind, (mix.get(kind) || 0) + weight);
    }
    return [...mix].map(([kind, weight]) => {
      const [dirt, stone] = CAVE_PAIRS[kind];
      const rock = stone + mod(world.worldId || 0, EVIL_VARIANTS[kind] || 1);
      return { kind, dirt, rock, weight };
    });
  };
}

// Main.cs:64858–64883 把海拔换成天空的透明度；玩家标记 ZoneSkyHeight 只表示所在高度带。
export function spaceAtmosphere(world, surface, y) {
  const base = 65 + 10 * (world.w / 4200) ** 2;
  return clamp01((y - base) / Math.max(1, surface / 5));
}
function starNoise(n) {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function createDepthBackground(world, onReady) {
  const surface = Math.max(1, world.worldSurface || Math.floor(world.h * 0.27));
  const rock = Math.max(surface + 1, world.rockLayer || Math.floor(world.h * 0.42));
  const maxTilesY = world.h;
  const hell = maxTilesY - 200;                       // Main.cs:3001 UnderworldLayer
  // Main.cs:54259-54261
  const magmaLayer = surface + Math.floor((maxTilesY - 330 - surface) / 6) * 6 - 5;

  const groundPx = Math.floor(surface) * 16;
  // GetRockTransitionPoint（Main.cs:54535）
  const rockTopPx = groundPx + Math.ceil((Math.floor(rock) * 16 - groundPx) / PERIOD) * PERIOD + 32;
  const magmaPx = magmaLayer * 16;
  const rockBottomPx = magmaPx + 600;                 // DrawRockLayer 的下界（Main.cs:54552）
  const magmaTopPx = magmaPx + 16 + 600 - 8;          // DrawMagmaLayer 的上界（Main.cs:54307）
  const hellPx = hell * 16;
  const hellGate = Math.max(0, maxTilesY - 220);
  // Main.cs:54326–54330、54509–54521。岩浆铺到整组六格的末尾，再接一格动画衔接贴图。
  const capPx = magmaTopPx + Math.max(0, Math.ceil((hellPx - magmaTopPx) / PERIOD)) * PERIOD;
  const caveEndPx = capPx + 16;
  const stylesAt = createUndergroundStyles(world, rock, magmaLayer);

  // Main.cs:55258-55267 的 _drawBackground_tempBack = 1,2,4,3,6,5：
  //   [1]=2 泥土、[3]=3 石头、[4]=6 岩浆衔接条、[5]=5 岩浆主体
  const LAYERS = [
    { id: 2, biome: 'dirt', top: groundPx, bottom: rockTopPx },
    { id: 3, biome: 'rock', top: rockTopPx, bottom: rockBottomPx },
    { id: 6, top: rockBottomPx, bottom: rockBottomPx + 16, strip: true },
    { id: 125, top: magmaTopPx, bottom: capPx, magma: true },
    { id: 185, top: capPx, bottom: caveEndPx, strip: true },
  ];

  const images = new Map();
  const tiles = new Map();
  // 背景亮度倍率（UI 滑块 0.5×~2×）。原版没有这一档，纯粹是给整图浏览看的：
  // 只乘在「远景背景」上（地下图层 / 地狱），不动地砖、墙和天空。
  let gain = 1;

  function get(path) {
    const existing = images.get(path);
    if (existing) return existing.complete && existing.naturalWidth ? existing : null;
    const img = new Image();
    images.set(path, img);
    img.onload = onReady;
    img.src = new URL(path + '.png', ASSETS).href;
    return null;
  }

  // 平铺单元：横 96 px；衔接条高 16，其余高 96（图集原本就是 96 高，每帧 96）
  function tile(id, frame) {
    const key = id + '/' + frame;
    if (tiles.has(key)) return tiles.get(key);
    const img = get('background/' + id);
    if (!img) return null;
    const h = id === 6 || id === 185 ? 16 : PERIOD;
    const sy = frame * h;
    const w = img.naturalWidth - 2 * MARGIN;
    if (w <= 0) return null;
    if (sy + h > img.naturalHeight) return null;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, MARGIN, sy, w, h, 0, 0, w, h);
    tiles.set(key, c);
    return c;
  }

  // 原版背景色是图集 × Lighting.GetColor（不做提亮）。整图浏览时原始值几乎全黑，
  // B 档（提亮）再给一条 gamma 曲线：保留纯黑，抬起中间调，等于原版 GlobalBrightness
  // 随深度上升的那点环境光。A 档保持原样，C 档不走这里。
  // 与 LIGHT_MODES（light.js:93）保持一致：B 档的地砖是 floor 0.1 + gamma 0.55，
  // 背景乘同一条曲线，才和地砖亮度统一（原版背景与地砖本来用同一个 GetColor）。
  const GRADE = { A: { g: 1, s: 1, f: 0 }, B: { g: 0.55, s: 1, f: 0.1 } };
  function gradedMask(fld, mode) {
    if (!fld || !fld.rawCanvas) return null;
    const gr = GRADE[mode] || GRADE.B;
    if (gr.g === 1 && gr.s === 1 && !gr.f && gain === 1) return fld.rawCanvas;
    const key = mode + '@' + gain;
    if (fld.gradedKey === key && fld.graded) return fld.graded;
    const c = document.createElement('canvas');
    c.width = fld.w; c.height = fld.h;
    const g = c.getContext('2d');
    g.drawImage(fld.rawCanvas, 0, 0);
    const img = g.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    const lut = new Uint8Array(256);
    // gain<1 只做乘法压暗；gain>1 额外加一条「背景曝光」抬底 —— 洞穴里光照本身接近 0，
    // 纯乘光永远乘不出可见的纹理，想看清地下背景必须给蒙版加一段常量底座。
    const lift = Math.max(0, gain - 1) * 0.35;
    for (let i = 0; i < 256; i++) {
      const v = 255 * Math.min(1, gr.s * gain * (gr.f + (1 - gr.f) * Math.pow(i / 255, gr.g)) + lift);
      lut[i] = Math.max(0, Math.min(255, Math.round(v)));
    }
    for (let i = 0; i < d.length; i += 4) {
      d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]];
    }
    g.putImageData(img, 0, 0);
    fld.graded = c;
    fld.gradedKey = key;
    return c;
  }

  // 固定压暗色也吃亮度倍率（三通道同乘，等价于 multiply 一个灰）
  const shade = (v) => {
    const c = Math.max(0, Math.min(255, Math.round(v * gain)));
    return 'rgb(' + c + ',' + c + ',' + c + ')';
  };

  function drawCave(ctx, cam, view, dpr, mode, lightField, frame, time) {
    const k = cam.z / 16;
    const wx0 = cam.x * 16, wy0 = cam.y * 16;
    const ww = view.w / k, wh = view.h / k;
    const vTop = Math.max(wy0, groundPx), vBot = Math.min(wy0 + wh, caveEndPx);
    if (vBot <= vTop) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 地下区域之外（地表以上）留给 background.js 的地平线补色，这里只覆盖 [地表, 地狱]
    const sy0 = Math.max(0, (groundPx - wy0) * k);
    const sy1 = Math.min(view.h, (caveEndPx - wy0) * k);
    if (sy1 > sy0) {
      ctx.beginPath();
      ctx.rect(0, sy0, view.w, sy1 - sy0);
      ctx.clip();
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, sy0, view.w, sy1 - sy0);
    }

    ctx.setTransform(k * dpr, 0, 0, k * dpr, -wx0 * k * dpr, -wy0 * k * dpr);
    ctx.imageSmoothingEnabled = false;
    // 只画世界内：光照网格算不到世界外，铺出去就是一条未压暗的原色带（Codex seq 79）。
    ctx.beginPath();
    ctx.rect(0, 0, world.w * 16, world.h * 16);
    ctx.clip();

    // 图七（10.2×）竖纹：createPattern 在分数缩放下用最近邻采样，每 96 世界 px
    // 会在设备空间凑出一条 1 px 的暗缝。改成屏幕空间按整数步长贴预烘小图，
    // 并向右下多盖 1 px（与分块/微光的做法一致）。
    const kd = k * dpr;
    const styles = wy0 < rockBottomPx ? stylesAt(cam.x + ww / 32, cam.y + wh / 32, time) : [];
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (globalThis.__bgPattern) {
      ctx.setTransform(k * dpr, 0, 0, k * dpr, -wx0 * k * dpr, -wy0 * k * dpr);
      for (const L of LAYERS) {
        const y0 = Math.max(L.top, wy0), y1 = Math.min(L.bottom, wy0 + wh);
        if (y1 <= y0) continue;
        const c = tile(L.id, L.magma || L.strip ? frame : 0);
        if (!c) continue;
        const pat = ctx.createPattern(c, 'repeat');
        if (!pat) continue;
        ctx.fillStyle = pat;
        ctx.fillRect(wx0 - PERIOD, y0, ww + PERIOD * 2, y1 - y0);
      }
    }
    if (!globalThis.__bgPattern) ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const L of LAYERS) {
      if (globalThis.__bgPattern) break;
      const y0 = Math.max(L.top, wy0);
      const y1 = Math.min(L.bottom, wy0 + wh);
      if (y1 <= y0) continue;
      const sTop = Math.round((y0 - wy0) * kd), sBot = Math.round((y1 - wy0) * kd);
      const width = Math.round(view.w * dpr);
      if (sBot <= sTop) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, sTop, width, sBot - sTop);
      ctx.clip();
      const selected = L.biome && styles.length
        ? styles.map(style => [style[L.biome], style.weight]) : [[L.id, 1]];
      let sum = 0;
      for (const [id, weight] of selected) {
        const c = tile(id, L.magma || L.strip ? frame : 0) || (id !== L.id ? tile(L.id, 0) : null);
        if (!c) continue;
        const tw = Math.max(1, Math.round(c.width * kd));
        const th = Math.max(1, Math.round(c.height * kd));
        const px = -mod(Math.round(wx0 * kd), tw);
        // 衔接条贴着层首；大平铺按世界坐标锚定。
        const anchor = L.strip ? L.top : 0;
        const py = sTop - mod(sTop - Math.round((anchor - wy0) * kd), th);
        sum += weight;
        ctx.globalAlpha = weight / sum;
        for (let sy = py; sy < sBot; sy += th) {
          for (let sx = px; sx < width; sx += tw) {
            // 融合群系时每一层边缘只能覆盖一次，避免透明重叠加深。
            ctx.drawImage(c, sx, sy, tw, th);
          }
        }
      }
      ctx.restore();
    }
    ctx.setTransform(k * dpr, 0, 0, k * dpr, -wx0 * k * dpr, -wy0 * k * dpr);

    if (mode === 'C') {
      // 关光照时退回原版 OldDrawBackground 的固定压暗
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = shade(0xb8b8b8);
      ctx.fillRect(wx0 - PERIOD, vTop, ww + PERIOD * 2, vBot - vTop);
      ctx.restore();
    } else if (lightField) {
      const cw = Math.ceil(ww / 16) + 2, chh = Math.ceil(wh / 16) + 2;
      const fld = lightField(Math.floor(cam.x), Math.floor(cam.y), cw, chh);
      const mask = gradedMask(fld, mode);
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      if (mask) {
        // 必须最近邻：光照画布本来就是 1 格 1 像素，放大后逐格常量色才是原版观感，
        // 做平滑会把整片洞穴压成一个灰调子（之前「背景发浅发平」的根因之一）。
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(mask, fld.x0 * 16, fld.y0 * 16, fld.w * 16, fld.h * 16);
      } else {
        // 低缩放时整屏的格数超过光照网格上限（tex.js MAX_FIELD_CELLS），拿不到逐格光。
        // 此时背景只剩 1~2 像素一格，用一档固定压暗就够，绝不能直接画原色（会变成一大块亮褐）。
        ctx.fillStyle = shade(mode === 'A' ? 0x2e : 0x6b);
        ctx.fillRect(wx0 - PERIOD, vTop, ww + PERIOD * 2, vBot - vTop);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  let caveSurface, overlapSurface, overlapPixels;
  const rawPixels = new WeakMap();
  function blendsAt(x, y) {
    if (!world.tiles?.wall) return true;
    if (x < 0 || x >= world.w || y < 0 || y >= maxTilesY) return false;
    const allows = gx => {
      if (gx < 0 || gx >= world.w) return false;
      const i = gx * maxTilesY + y, { wall, coat } = world.tiles;
      return WALL_LIGHT.has(wall[i]) || Boolean(coat?.[i] & COAT_INVISIBLE_WALL);
    };
    return allows(x - 1) || allows(x) || allows(x + 1);
  }

  function drawCaveOverHell(ctx, cam, view, dpr, mode, lightField, frame, time) {
    if (cam.y + view.h / cam.z < hellGate || cam.y * 16 >= caveEndPx) {
      drawCave(ctx, cam, view, dpr, mode, lightField, frame, time);
      return;
    }
    const x0 = Math.floor(cam.x) - 1, y0 = Math.floor(cam.y) - 1;
    const w = Math.ceil(cam.x + view.w / cam.z) + 1 - x0;
    const h = Math.ceil(cam.y + view.h / cam.z) + 1 - y0;
    const sw = Math.round(view.w * dpr), sh = Math.round(view.h * dpr);
    if (caveSurface?.canvas.width !== sw || caveSurface.canvas.height !== sh) caveSurface = buffer(sw, sh);
    if (overlapSurface?.canvas.width !== w || overlapSurface.canvas.height !== h) {
      overlapSurface = buffer(w, h);
      overlapPixels = overlapSurface.createImageData(w, h);
    }
    const fld = mode !== 'C' ? lightField?.(Math.floor(cam.x), Math.floor(cam.y), w, h) : null;
    const raw = fld?.rawCanvas;
    let colors = raw && rawPixels.get(raw);
    if (raw && !colors) {
      colors = raw.getContext('2d').getImageData(0, 0, raw.width, raw.height).data;
      rawPixels.set(raw, colors);
    }
    const img = overlapPixels;
    for (let dy = 0; dy < h; dy++) {
      const y = y0 + dy, p = clamp01((caveEndPx / 16 - y - 0.5) / (caveEndPx / 16 - hellGate));
      const base = p * p * (3 - 2 * p);
      for (let dx = 0; dx < w; dx++) {
        const x = x0 + dx;
        const rx = x - fld?.x0, ry = y - fld?.y0;
        const c = (ry * raw?.width + rx) * 4;
        const valid = colors && rx >= 0 && ry >= 0 && rx < raw.width && ry < raw.height;
        // 54354：墙不通光且 RGB 都非零的格相对于下层更早让出。
        const eligible = p === 1 || blendsAt(x, y) || (valid && !(colors[c] && colors[c+1] && colors[c+2]));
        img.data[(dy * w + dx) * 4 + 3] = Math.round(255 * (eligible ? base : base * base));
      }
    }
    overlapSurface.putImageData(img, 0, 0);
    const layer = caveSurface;
    layer.clearRect(0, 0, sw, sh);
    drawCave(layer, cam, view, dpr, mode, lightField && (() => fld), frame, time);
    layer.save();
    layer.globalCompositeOperation = 'destination-in';
    layer.imageSmoothingEnabled = true;
    layer.drawImage(overlapSurface.canvas, (x0 - cam.x) * cam.z * dpr, (y0 - cam.y) * cam.z * dpr,
      w * cam.z * dpr, h * cam.z * dpr);
    layer.restore();
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(layer.canvas, 0, 0);
    ctx.restore();
  }

  // 地狱图层是整幅图，乘光走不通（原版这层本来就不吃光照），亮度倍率用
  // Canvas filter=brightness 预烘一张，按 (图层, 帧, 倍率) 缓存。
  const hellTiles = new Map();
  function hellSprite(img, i, sx, sy, sw, sh) {
    if (gain === 1) return { img, sx, sy };
    const key = i + ':' + sx + ':' + sy + '@' + gain;
    let e = hellTiles.get(key);
    if (!e) {
      e = document.createElement('canvas');
      e.width = sw; e.height = sh;
      const c = e.getContext('2d');
      if ('filter' in c) c.filter = 'brightness(' + gain + ')';
      c.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      hellTiles.set(key, e);
    }
    return { img: e, sx: 0, sy: 0 };
  }

  function drawHell(ctx, cam, view, dpr, time) {
    if (cam.y + view.h / cam.z < hellGate) return;
    const { cx, cy } = backgroundCamera(cam, view);
    const centerX = cx * 16, centerY = cy * 16;
    const frame = Math.floor(time / 125) % 4;
    const pushUp = (Math.min(2, Math.max(1, cam.z / 16)) - 1) * 100;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const width = Math.round(view.w * dpr), height = Math.round(view.h * dpr);
    // 极低缩放能同屏看到地表与地狱，保留地表上方的天空。
    if (cam.y < surface) {
      const top = Math.max(0, Math.round((surface - cam.y) * cam.z * dpr));
      ctx.beginPath();
      ctx.rect(0, top, width, Math.max(0, height - top));
      ctx.clip();
    }
    // 原版按视口底边进入门限启动整组图层，不在 UnderworldLayer 切断图层上沿。
    ctx.fillStyle = '#0b0307';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = false;
    // Main.cs:54108-54239，WorldGen.cs:7555-7559 的默认深度组。
    for (let i = 4; i >= 0; i--) {
      const img = get('underworld/' + i);
      if (!img) continue;
      const animated = i === 1;
      const sw = img.naturalWidth / (animated ? 2 : 1), sh = img.naturalHeight / (animated ? 2 : 1);
      const sx = animated ? (frame >> 1) * sw : 0, sy = animated ? (frame % 2) * sh : 0;
      const scale = i === 4 ? 0.5 : 1.3;
      const p = 1 / (i * 2 + 3), w = Math.max(1, Math.floor(sw * scale)), h = sh * scale;
      const y = Math.floor((hellPx - centerY + h / 2) * p + view.h / 2 - h / 2 + HELL_OFFSETS[i] - pushUp);
      // Main.cs:54220–54239 的步进比源框宽度少一个纹素。先映射到设备像素，
      // 再以同一整数步长推进，额外覆盖只补设备像素边缘。
      const step = Math.max(1, Math.round((sw - 1) * scale * dpr));
      const dw = Math.max(step + 1, Math.ceil(sw * scale * dpr));
      const x0 = -mod(Math.floor((centerX * p + w / 2) * dpr), step);
      const top = Math.floor(y * dpr), bottom = Math.ceil((y + h) * dpr);
      const sprite = hellSprite(img, i, sx, sy, sw, sh);
      for (let x = x0; x < width; x += step) ctx.drawImage(sprite.img, sprite.sx, sprite.sy, sw, sh, x, top, dw, bottom - top);
      if (i === 0 && bottom < height) {
        ctx.fillStyle = '#0b0307';
        ctx.fillRect(0, bottom, width, height - bottom);
      }
    }
    ctx.restore();
  }

  function drawSpace(ctx, cam, view, dpr) {
    const atmo = y => spaceAtmosphere(world, surface, y);
    if (atmo(cam.y) === 1) return;
    const g = backgroundCamera(cam, view), projectX = g.cx * 2, projectY = g.cy * 1.2;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 原版黑度由世界宽度和海拔决定；逐扫描高度写入渐变以免视口中途硬切。
    const top = Math.max(0, 1 - atmo(cam.y)), bottom = 1 - atmo(cam.y + view.h / cam.z);
    const g0 = ctx.createLinearGradient(0, 0, 0, view.h);
    g0.addColorStop(0, 'rgba(0,0,0,' + top + ')');
    g0.addColorStop(1, 'rgba(0,0,0,' + bottom + ')');
    const start = 65 + 10 * (world.w / 4200) ** 2;
    for (const [y, opacity] of [[start, 1], [start + surface / 5, 0]]) {
      const f = (y - cam.y) * cam.z / view.h;
      if (f > 0 && f < 1) g0.addColorStop(f, 'rgba(0,0,0,' + opacity + ')');
    }
    ctx.fillStyle = g0;
    ctx.fillRect(0, 0, view.w, view.h);
    ctx.imageSmoothingEnabled = false;
    // Main.cs:63750 / 64702–64756。固定世界散布，复用 Star_0..4，随大气厚度渐隐。
    const spacing = 48;
    for (let x = Math.floor(projectX / spacing); x <= Math.floor((projectX + view.w) / spacing); x++) {
      for (let y = Math.floor(projectY / spacing); y <= Math.floor((projectY + view.h) / spacing); y++) {
        const seed = Math.imul(x, 73428767) ^ Math.imul(y, 912931) ^ (world.worldId || 0);
        if (starNoise(seed) < 0.38) continue;
        const px = x * spacing - projectX + starNoise(seed ^ 431) * spacing;
        const py = y * spacing - projectY + starNoise(seed ^ 719) * spacing;
        const opacity = (1 - atmo(cam.y + py / cam.z)) ** 2;
        if (opacity <= 0.02) continue;
        const img = get('background/star-' + Math.floor(starNoise(seed ^ 311) * 5));
        if (!img) continue;
        const size = 0.32 + 0.48 * starNoise(seed ^ 583);
        ctx.globalAlpha = opacity * (0.45 + starNoise(seed ^ 149) * 0.52);
        ctx.drawImage(img, Math.round(px), Math.round(py), Math.max(1, Math.round(img.naturalWidth * size)),
          Math.max(1, Math.round(img.naturalHeight * size)));
      }
    }
    ctx.restore();
  }

  return {
    draw(ctx, cam, view, dpr, time, lightMode, lightField) {
      // Main.cs:63880-63887：每 8 tick（≈133 ms）推进一帧，0..2
      const frame = Math.floor(time / 133) % 3;
      drawSpace(ctx, cam, view, dpr);
      drawHell(ctx, cam, view, dpr, time);
      drawCaveOverHell(ctx, cam, view, dpr, lightMode, lightField, frame, time);
    },
    // UI 滑块：0.5×~2×，返回 true 表示真的变了（调用方据此置 dirty）
    setBrightness(v) {
      const k = Math.max(0.5, Math.min(2, Number(v) || 1));
      if (Math.abs(k - gain) < 1e-4) return false;
      gain = k;
      return true;
    },
    getBrightness() { return gain; },
    animates(cam, view) {
      const y0 = cam.y, y1 = cam.y + view.h / cam.z;
      return y1 >= rockBottomPx / 16 || y1 >= hellGate;
    },
    info: { groundPx, rockTopPx, rockBottomPx, magmaTopPx, hellPx, magmaLayer, hellGate, caveEndPx },
  };
}
