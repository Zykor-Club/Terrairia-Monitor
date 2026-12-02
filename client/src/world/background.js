// 地表远景层（surface background）：把客户端 Main.DrawSurfaceBG 的各群系层按原公式搬到 Canvas2D。
// 依据（Terraria 1.4.6.1 反编译源码）：
//   Main.cs:60922 DrawSurfaceBG            magic = -(screenY-300)/(worldSurface*16)，bgGlobalScaleMultiplier = 2，pushBGTopHack = 30
//   Main.cs:65631 ComputeScAdj             屏幕竖直补偿
//   Main.cs:61440 BackMountainsStep1       山脊1  parallax .15  scale 1.00  top = magic*1300+1090
//   Main.cs:61517 BackMountainsStep2       山脊2  parallax .20  scale 1.15  top = magic*1400+1260
//   Main.cs:62912 DrawSurfaceBG_Forest     森林 1.25/.40/1800+1500 · 1.31/.43/1950+1750 · 1.34/.49/2100+2000
//   Main.cs:61941 DrawSurfaceBG_Snow       雪地 同上三组
//   Main.cs:62416 DrawSurfaceBG_Hallow     神圣 同上三组
//   Main.cs:62748 DrawSurfaceBG_Corrupt    腐化 同上三组（第 2 层水平翻转）
//   Main.cs:61828 DrawSurfaceBG_Crimson    猩红 同上三组
//   Main.cs:62567 DrawSurfaceBG_Jungle     丛林 1800+1660 · 1950+1840 · 2100+2060（第 2 层水平翻转）
//   Main.cs:62658 DrawSurfaceBG_Desert     沙漠 1.25/.37/1800+1750 · 1.34/.49/2100+2150 · 1.34/.49/2100+2150
//   Main.cs:61622 DrawSurfaceBG_Mushroom   蘑菇 1.25/.40/1800+1400 · 1.32/.43/1950+1675 · 1.36/.49/2100+1950
//   WorldGen.cs:7156 setBG / :7580 SetForestBGSet  各群系默认变体的贴图编号
//   Main.cs:61376 GetLayerYOffset          默认变体的编号都是 0，无需额外偏移
// 说明：背景是「屏幕空间」绘制，1 原生像素 = 100% 缩放时 1 屏幕像素（方块 16px）；
//      我们的 cam.z 是「每格多少屏幕像素」，所以原生 → 屏幕的换算系数 k = cam.z / 16。
import { F_ACTIVE } from './wld.js';

// 各群系的代表方块：地表前几格实心方块的类型投票（用于挑背景样式）
const GROUPS = [
  { key: 'mushroom', id: 19, types: new Set([70, 71, 72]) },
  { key: 'corrupt', id: 5, types: new Set([23, 24, 25, 32, 112]) },
  { key: 'crimson', id: 6, types: new Set([199, 200, 201, 203, 234, 352]) },
  { key: 'hallow', id: 7, types: new Set([109, 110, 113, 117, 164]) },
  { key: 'snow', id: 3, types: new Set([147, 148, 161, 162]) },
  { key: 'jungle', id: 12, types: new Set([59, 60, 61, 62]) },
  { key: 'desert', id: 14, types: new Set([53, 396, 397, 398, 399]) },
];

const OCEAN_ID = 10;
const SPACE_ID = 32;
const ROCK_ID = 31;
const FOREST_ID = 1;

const SHEET = new URL('../../assets/background/', import.meta.url);

// Main.cs:63660、63693–63695，背景和地形共享世界中心，背景保持原生屏幕比例。
// cam.x/y 是客户端地形左上，只有 URL x/y 表示中心。
export function backgroundCamera(cam, view) {
  const cx = cam.x + view.w / (2 * cam.z), cy = cam.y + view.h / (2 * cam.z);
  return { cx, cy, spX: cx * 16 - view.w / 2, spY: Math.max(0, cy * 16 - view.h / 2) };
}

// 每层的参数：[贴图编号, 缩放, 视差, top 系数, top 常数, 是否水平翻转]
// 编号 -1 表示该层缺省（客户端同样跳过）。
const L_FOREST = [[9, 1.25, 0.40, 1800, 1500, 0], [10, 1.31, 0.43, 1950, 1750, 0], [11, 1.34, 0.49, 2100, 2000, 0]];
const L_JUNGLE = [[15, 1.25, 0.40, 1800, 1660, 0], [16, 1.31, 0.43, 1950, 1840, 1], [17, 1.34, 0.49, 2100, 2060, 0]];
const L_CORRUPT = [[12, 1.25, 0.40, 1800, 1500, 0], [13, 1.31, 0.43, 1950, 1750, 1], [14, 1.34, 0.49, 2100, 2000, 0]];
const L_CRIMSON = [[43, 1.25, 0.40, 1800, 1500, 0], [44, 1.31, 0.43, 1950, 1750, 0], [45, 1.34, 0.49, 2100, 2000, 0]];
const L_HALLOW = [[29, 1.25, 0.40, 1800, 1500, 0], [30, 1.31, 0.43, 1950, 1750, 0], [31, 1.34, 0.49, 2100, 2000, 0]];
const L_SNOW = [[37, 1.25, 0.40, 1800, 1500, 0], [38, 1.31, 0.43, 1950, 1750, 0], [39, 1.34, 0.49, 2100, 2000, 0]];
const L_DESERT = [[21, 1.25, 0.37, 1800, 1750, 0], [20, 1.34, 0.49, 2100, 2150, 0], [-1, 1.34, 0.49, 2100, 2150, 0]];
const L_MUSHROOM = [[46, 1.25, 0.40, 1800, 1400, 0], [47, 1.32, 0.43, 1950, 1675, 0], [48, 1.36, 0.49, 2100, 1950, 0]];

// 群系 → 山脊两层 + 树线三层
const STYLES = {
  forest: { mnt: [7, 8], layer: L_FOREST },
  corrupt: { mnt: [23, 22], layer: L_CORRUPT },
  crimson: { mnt: [24, 42], layer: L_CRIMSON },
  hallow: { mnt: [7, 8], layer: L_HALLOW },
  jungle: { mnt: [7, 8], layer: L_JUNGLE },
  snow: { mnt: [35, 36], layer: L_SNOW },
  desert: { mnt: [24, 25], layer: L_DESERT },
  mushroom: { mnt: [7, 8], layer: L_MUSHROOM },
  ocean: { mnt: [-1, 28], layer: [] }, // Main.cs:61555，海洋使用独立远景。
};

export const STYLE_BY_BIOME = { 1: 'forest', 5: 'corrupt', 6: 'crimson', 7: 'hallow', 3: 'snow', 12: 'jungle', 14: 'desert', 19: 'mushroom', 10: 'ocean' };

const ALL_IDS = (() => {
  const s = new Set();
  for (const k in STYLES) {
    for (const id of STYLES[k].mnt) if (id >= 0) s.add(id);
    for (const L of STYLES[k].layer) if (L[0] >= 0) s.add(L[0]);
  }
  return [...s].sort((a, b) => a - b);
})();

function ieeeRemainder(a, b) { return a - Math.round(a / b) * b; }

// Main.cs:65631 ComputeScAdj
function computeScAdj(spY, screenH, worldSurface, maxTilesY) {
  let num = (worldSurface * 16) / (spY + screenH);
  let num2 = maxTilesY * 0.15 * 16 - spY;
  if (num2 < 0) num2 = 0;
  num2 *= 0.00025;
  const num3 = num2 * num2;
  num *= 0.45 - num3;
  if (maxTilesY <= 1200) return num * -500;
  if (maxTilesY <= 1800) return num * -300;
  return num * -150;
}
undefined
export function createSurfaceBg(world, onReady, getStyle) {
  const images = new Map();
  const tinted = new Map();
  const bottoms = new Map();   // 贴图底行平均色：用于把树线向下补到地平线（见 draw 里的 extend）
  let lastTint = '';
  let ready = 0, failed = 0;
  let curKey = '';

  function load(id) {
    let rec = images.get(id);
    if (rec) return rec;
    rec = { img: null, ok: false };
    images.set(id, rec);
    const img = new Image();
    img.onload = () => { rec.img = img; rec.ok = true; ready++; if (onReady) onReady(); };
    img.onerror = () => { rec.ok = false; failed++; };
    img.src = new URL(id + '.png', SHEET).href;
    return rec;
  }

  // 背景颜色 = 贴图 × ColorOfTheSkies；用离屏画布做一次 multiply，再用 destination-in 还原 alpha
  function tintOf(rec, tint) {
    const key = rec.img.src + (tint ? tint.join(',') : '1,1,1');
    let c = tinted.get(key);
    if (c) return c;
    const w = rec.img.naturalWidth, h = rec.img.naturalHeight;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const g = cv.getContext('2d');
    g.drawImage(rec.img, 0, 0);
    const t = tint || [1, 1, 1];
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = 'rgba(' + Math.round(255 * t[0]) + ',' + Math.round(255 * t[1]) + ',' + Math.round(255 * t[2]) + ',1)';
    g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(rec.img, 0, 0);
    g.globalCompositeOperation = 'source-over';
    if (tinted.size > 24) tinted.clear();
    tinted.set(key, cv);
    return cv;
  }

  // 贴图底行的平均色（再乘天空色）。原版远景的树线贴图底部是一整条纯色，
  // 直接把它往下延伸在视觉上与「树线一直铺到地平线」等价。
  function bottomColor(rec, tint) {
    const key = rec.img.src + '|' + (tint ? tint.join(',') : '1,1,1');
    if (bottoms.has(key)) return bottoms.get(key);
    const w = rec.img.naturalWidth, h = rec.img.naturalHeight;
    // 只有底边连续且不透明的贴图可以续底，避免把透明区填成实色色带。
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = 1;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.drawImage(rec.img, 0, h - 1, w, 1, 0, 0, w, 1);
    const px = g.getImageData(0, 0, w, 1).data;
    const sum = [0, 0, 0];
    let count = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 250) continue;
      for (let ch = 0; ch < 3; ch++) sum[ch] += px[i + ch];
      count++;
    }
    const t = tint || [1, 1, 1];
    const c = count >= w * 0.95 ? 'rgb(' + sum.map((v, ch) => Math.round(v / count * t[ch])).join(',') + ')' : null;
    if (bottoms.size > 64) bottoms.clear();
    bottoms.set(key, c);
    return c;
  }

  const surface = Math.max(1, world.worldSurface || Math.floor(world.h * 0.27));
  const maxTilesY = world.h;
  for (const id of ALL_IDS) load(id);

  return {
    get ready() { return ready; },
    get failed() { return failed; },
    get style() { return curKey || 'forest'; },
    ids: ALL_IDS,
    // 预加载（切到贴图模式时提前触发，避免第一帧空白）
    warm() { for (const id of ALL_IDS) load(id); },

    // 调试：返回当前相机下各层的屏幕位置（top/bottom，单位=屏幕像素）
    debug(cam, view, dpr) {
      const k = 1, H = view.h;
      const { spY, cx, cy } = backgroundCamera(cam, view);
      const magic = -(spY - 300) / (surface * 16);
      const scAdj = computeScAdj(spY, H, surface, maxTilesY);
      const set = STYLES[(getStyle && getStyle(cx, cy)) || 'forest'] || STYLES.forest;
      const rows = [];
      const add = (id, scale, top) => { const rec = images.get(id); const h = rec && rec.img ? rec.img.naturalHeight * scale : 0; rows.push({ id, top: top * k, bottom: (top + h) * k, h: h * k }); };
      add(set.mnt[0], 2, magic * 1300 + 1090 + scAdj + 30);
      add(set.mnt[1], 2.3, magic * 1400 + 1260 + scAdj + 30);
      for (const L of set.layer) add(L[0], L[1] * 2, magic * L[3] + L[4] + scAdj + 30);
      return { surface, spY, magic, scAdj, k, H, style: curKey, rows };
    },

    // ctx 已由调用方 setTransform(1,0,0,1,0,0)；这里自己按 dpr 设屏幕变换。
    // cam: { x, y, z }（格 / 格 / 每格屏幕像素）；getStyle(camX, camY) 返回 STYLES 的键
    draw(ctx, cam, view, dpr, skyTint) {
      const { spX, spY, cx, cy } = backgroundCamera(cam, view);
      const W = view.w, H = Math.min(view.h, (surface + 2 - cam.y) * cam.z);
      if (H <= 0 || spY >= surface * 16 + 16) return;
      curKey = (getStyle && getStyle(cx, cy)) || 'forest';
      const set = STYLES[curKey] || STYLES.forest;
      const magic = -(spY - 300) / (surface * 16);
      const scAdj = computeScAdj(spY, view.h, surface, maxTilesY);
      const push = 30;
      const tintKey = skyTint ? skyTint.join(',') : '';
      if (tintKey !== lastTint) { lastTint = tintKey; tinted.clear(); }
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.clip();
      ctx.imageSmoothingEnabled = false;
      const layer = (id, scale, parallax, top, flip, extend) => {
        if (id == null || id < 0) return;
        const rec = load(id);
        if (!rec.ok) return;
        const img = tintOf(rec, skyTint);
        const wScaled = Math.max(1, Math.trunc(rec.img.naturalWidth * scale));
        const startX = Math.trunc(-ieeeRemainder(spX * parallax, wScaled) - wScaled / 2);
        const loops = Math.floor(W / wScaled) + 2;
        const dw = wScaled, dh = rec.img.naturalHeight * scale;
        for (let i = 0; i < loops; i++) {
          const x = startX + wScaled * i;
          if (flip) { ctx.save(); ctx.translate(x + dw, top); ctx.scale(-1, 1); ctx.drawImage(img, 0, 0, dw, dh); ctx.restore(); }
          else ctx.drawImage(img, x, top, dw, dh);
        }
        // 树线补底：视口比背景高时（拉高窗口 / 缩小很多 / 相机偏下），树线底边以下会露出天空，
        // 形成「背景上移、下面一片空白」。原版靠地平线上移把它挡掉，我们这里直接用贴图底行色续下去。
        if (extend && top + dh > 0 && top + dh < H) {
          const color = bottomColor(rec, skyTint);
          if (color) {
            const by = Math.floor((top + dh) * dpr) / dpr;
            ctx.fillStyle = color;
            ctx.fillRect(0, by, W, H - by);
          }
        }
      };
      const mul = 2;   // Main.cs:60954 bgGlobalScaleMultiplier = 2
      // 山脊 1 / 2（Main.cs:61440 / 61517）
      layer(set.mnt[0], 1 * mul, 0.15, magic * 1300 + 1090 + scAdj + push, 0);
      layer(set.mnt[1], 1.15 * mul, 0.2, magic * 1400 + 1260 + scAdj + push, 0);
      // 树线三层
      const near = set.layer.findLastIndex(L => L[0] >= 0);
      set.layer.forEach((L, i) => layer(L[0], L[1] * mul, L[2], magic * L[3] + L[4] + scAdj + push, L[5], i === near));
      ctx.restore();
    },
  };
}

const OCEAN_EDGE = 380;   // Main.cs:57993 (num2 < 380 || num2 > maxTilesX - 380)
const SKY_HEIGHT = 80;    // 离地表这么高当作太空层（客户端 ZoneSkyHeight）

export function createBackground(world) {
  const W = world.w, H = world.h;
  const T = world.tiles;
  const surface = Math.max(1, world.worldSurface || Math.floor(H * 0.27));
  const rock = Math.max(surface + 1, world.rockLayer || Math.floor(H * 0.42));
  const cache = new Map();   // 每 64 列一条，避免每帧重算

  // 一列的地表：从「相机高度与海平面的较低者」下方 40 格开始往下找第一个实心格，
  // 取它和后面几格投票（浮空岛因为它在那一列上方，不会被扫到）。
  function columnTypes(x, out, fromY) {
    let y = Math.max(0, fromY);
    for (; y < Math.min(H, surface + 60); y++) {
      const i = x * H + y;
      if (T.flags[i] & F_ACTIVE) {
        for (let k = 0; k < 4 && y + k < H; k++) {
          const j = x * H + y + k;
          if (T.flags[j] & F_ACTIVE) out[T.type[j]] = (out[T.type[j]] || 0) + 1;
        }
        return;
      }
    }
  }

  function pick(cxIn, cyIn) {
    // 必须取整：列扫描与数组下标都是整数，相机坐标是小数，直接用会让 T.flags[x*H+y] 取到 undefined
    const cx = Math.round(cxIn), cy = Math.round(cyIn);
    const key = (cx >> 6) + ':' + (cy >> 6);   // 竖直也要分桶：同一列在不同高度看到的群系可能不同
    let hit = cache.get(key);
    if (hit && hit.surface === surface) return hit.result;

    const counts = Object.create(null);
    let n = 0;
    const fromY = Math.round(Math.min(surface, cy)) - 40;
    for (let x = cx - 48; x <= cx + 48; x += 6) {
      if (x < 0 || x >= W) continue;
      columnTypes(x, counts, fromY);
      n++;
    }

    const nearEdge = cx < OCEAN_EDGE || cx > W - OCEAN_EDGE;
    const above = cy < surface + 10;

    let result = FOREST_ID;
    let name = '森林';
    let style = 'forest';
    if (n > 0) {
      // 票数超过 1/4 才切换，避免零星方块把整片改成别的群系
      const need = Math.max(2, Math.floor(n / 4));
      for (const g of GROUPS) {
        let c = 0;
        for (const t in counts) if (g.types.has(+t)) c += counts[t];
        if (c >= need) { result = g.id; name = g.key === 'mushroom' ? '蘑菇地' : ({ corrupt: '腐化', crimson: '猩红', hallow: '神圣', snow: '雪地', jungle: '丛林', desert: '沙漠' })[g.key]; style = g.key; break; }
      }
    }
    if ((result === FOREST_ID || result === 14) && nearEdge && above) { result = OCEAN_ID; name = '海洋'; style = 'ocean'; }
    // 深度只影响旧的 id/name 提示，不改背景样式：地表远景层看的是「这一列地表是什么群系」
    if (cy > rock) { result = ROCK_ID; name = '地下'; }
    else if (cy < surface - SKY_HEIGHT) { result = SPACE_ID; name = '太空'; }

    const out = { id: result, name, style };
    cache.set(key, { surface, result: out });
    if (cache.size > 256) cache.clear();
    return out;
  }

  return { pick, surface, rock, ids: [FOREST_ID, 3, 5, 6, 7, 10, 12, 14, 19, 31, 32] };
}
