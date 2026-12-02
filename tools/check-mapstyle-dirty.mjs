// 用法：node MapViewer/tools/check-mapstyle-dirty.mjs [worldPath]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { buildMapStyle } from '../client/src/world/mapstyle.js';
import { createMapStylePainter } from '../client/src/world/mapstyle-dirty.js';
import { parseWorld, F_ACTIVE, F_INACTIVE } from '../client/src/world/wld.js';

const require = createRequire(new URL('../node-render/smoke.mjs', import.meta.url));
const { createCanvas, Image } = require('@napi-rs/canvas');
globalThis.document = {
  createElement(tag) {
    assert.equal(tag, 'canvas');
    return createCanvas(1, 1);
  },
};
globalThis.Image = Image;

function compare(actual, expected, label) {
  assert.equal(actual.width, expected.width, label);
  assert.equal(actual.height, expected.height, label);
  const a = actual.getContext('2d'), b = expected.getContext('2d');
  const { width, height } = actual;
  for (let y = 0; y < height; y += 64) {
    const h = Math.min(64, height - y);
    const ap = a.getImageData(0, y, width, h).data;
    const bp = b.getImageData(0, y, width, h).data;
    const bytes = p => Buffer.from(p.buffer, p.byteOffset, p.byteLength);
    if (bytes(ap).equals(bytes(bp))) continue;
    for (let i = 0; i < ap.length; i += 4) {
      const rgba = arr => Array.from(arr.subarray(i, i + 4));
      const pixel = rgba(ap), base = rgba(bp);
      if (pixel.some((v, c) => v !== base[c])) {
        const j = i / 4;
        console.error(`FAIL ${label} (${j % width},${y + Math.floor(j / width)}) dirty=${pixel} full=${base}`);
        process.exit(1);
      }
    }
  }
}

// 修改油漆使输出发生变化，同时保持光场和相邻格的选色输入不变。
function repaintOne(world, [x0, y0, x1, y1], undo) {
  const { h, w, tiles: t } = world;
  for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) {
    for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) {
      const i = x * h + y;
      const active = (t.flags[i] & (F_ACTIVE | F_INACTIVE)) === F_ACTIVE;
      const a = active ? t.aux : t.wall[i] && t.liquid[i] <= 32 ? t.waux : null;
      if (a) {
        const old = a[i];
        undo.push(() => { a[i] = old; });
        a[i] = old === 30 ? 1 : 30;
        return;
      }
    }
  }
}

function rectangles(w, h) {
  let state = 0x8341a2e;
  const next = range => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 0x100000000 * range);
  };
  const rw = Math.min(200, w), rh = Math.min(150, h);
  return Array.from({ length: 20 }, () => {
    const x = next(w - rw + 1), y = next(h - rh + 1);
    return [x, y, x + rw, y + rh];
  });
}

function checkWorld(world, opts, label, rects) {
  const painter = createMapStylePainter(world, opts);
  const all = painter.paintAll();
  const baseline = buildMapStyle(world, opts);
  compare(painter.canvas, baseline.canvas, `${label} paintAll`);
  // 时辰变化走「分片重算光照」：结果必须和整图逐字节一致（切片边界不能漏光）。
  const snap = createCanvas(world.w, world.h);
  snap.getContext('2d').drawImage(painter.canvas, 0, 0);
  const steps = painter.planRelight();
  while (painter.relightStep(1e9)) { /* 吃完全部分片 */ }
  assert.equal(painter.relightPending(), 0);
  compare(painter.canvas, snap, `${label} 分片重算`);
  console.log(`  OK 分片重算 ${steps} 片与整图一致`);
  const { w, h } = world;
  const cx = Math.floor(w / 2), cy = Math.floor(h / 2);
  const edges = [
    [0, 0, 5, 4],
    [w - 5, 0, w - 1, 5],
    [w - 1, h - 1, w + 2, h + 2],
    [-3, 126, 7, 131],
    [cx, 127, cx + 3, 130],
    [cx, cy, cx + 1, cy + 1],
  ];
  const undo = [];
  let sums;
  try {
    rects.forEach(rect => repaintOne(world, rect, undo));
    const t0 = performance.now();
    for (const rect of rects) painter.paintRect(...rect);
    const elapsed = performance.now() - t0;
    sums = { elapsed, ...painter.stats() };
    for (const edge of edges) {
      repaintOne(world, edge, undo);
      painter.paintRect(...edge);
    }
    painter.paintRect(-5, 0, -1, 3);
    painter.paintRect(0, 0, 0, 3);
    compare(painter.canvas, buildMapStyle(world, opts).canvas, `${label} 局部更新`);
    assert.equal(painter.stats().rects, 26);
    assert.equal(painter.stats().fulls, 1);
  } finally {
    undo.reverse().forEach(restore => restore());
  }
  const f = v => v.toFixed(1);
  console.log(`OK ${label} ${w}×${h} RGBA 全量及 26 个矩形一致，修改 ${undo.length} 格`);
  console.log(`  buildMapStyle ${f(baseline.ms)} ms | paintAll ${f(all.ms)} ms（光照 ${f(all.lightMs)} ms）`
    + ` | 20×200×150 共 ${f(sums.elapsed)} ms（光照 ${f(sums.lightMs - all.lightMs)} ms）`);
}

function checkLightChange(w, h, halfSize) {
  // 奇数边界、暗背景与条带交界光源。大世界也验证降采样后的光源增删。
  const n = w * h;
  const tiles = {
    type: new Uint16Array(n), wall: new Uint16Array(n).fill(27),
    flags: new Uint8Array(n), liquid: new Uint8Array(n),
    coat: new Uint8Array(n), aux: new Uint8Array(n), waux: new Uint8Array(n),
  };
  const world = { w, h, worldSurface: 150, tiles };
  const cx = 349, cy = 127, i = cx * h + cy;
  // 保留一片能播种天光的空气，用来断言改时刻真的改变显示。
  for (let x = 45; x < 85; x++) tiles.wall.fill(0, x * h + 20, x * h + 85);
  const opts = { lightFloor: 0 };
  const p = createMapStylePainter(world, opts);
  p.paintAll();
  const pixels = p.canvas.getContext('2d');
  const daylight = pixels.getImageData(85, 50, 1, 1).data[0];
  const lightLevel = () => pixels.getImageData(cx + 4, cy, 1, 1).data[0];
  const before = lightLevel();
  tiles.type[i] = 4;
  tiles.flags[i] = F_ACTIVE;
  const halo = halfSize ? 200 : 100;
  const repaint = () => p.paintRect(cx - halo, cy - halo, cx + halo + 1, cy + halo + 1);
  repaint();
  assert.ok(lightLevel() > before);
  compare(p.canvas, buildMapStyle(world, opts).canvas, '跨条带光源添加');
  tiles.flags[i] = 0;
  repaint();
  assert.equal(lightLevel(), before);
  compare(p.canvas, buildMapStyle(world, opts).canvas, '跨条带光源移除');
  console.log(`OK ${halfSize ? '半分辨率' : '原分辨率'}光照跨条带添加、删除光源`);
  if (halfSize) return;

  p.setTime(1);
  p.paintAll();
  assert.ok(pixels.getImageData(85, 50, 1, 1).data[0] < daylight);
  p.paintRect(83, 45, 97, 56);
  const night = createMapStylePainter(world, opts);
  night.setTime(1);
  night.paintAll();
  compare(p.canvas, night.canvas, '当前时刻局部更新');
  console.log('OK 夜间局部更新');
}

const filename = process.argv[2] ?? 'C:/Users/星梦/Documents/My Games/Terraria/Worlds/West.wld';
const world = parseWorld(readFileSync(filename));
const rects = rectangles(world.w, world.h);
checkWorld(world, {}, '默认光照', rects);
checkWorld(world, { light: false }, '关闭光照', rects);
checkLightChange(701, 333, false);
checkLightChange(4099, 977, true);
console.log('OK 小地图脏矩形自检通过');
