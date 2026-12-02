// 用法：node tools/check-surface-wave.mjs
// 半砖/斜坡/部分液位的水面必须有水线帧与波浪高光（m19082）。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createLiveWorld } from '../client/src/world/live.js';
import { createTexRenderer } from '../client/src/world/tex.js';
import { computeLiquid } from '../client/src/world/liquid.js';
import { F_ACTIVE, F_HALF, F_LIQUID_SHIFT } from '../client/src/world/wld.js';

const { createCanvas, Image } = createRequire(new URL('../node-render/package.json', import.meta.url))('@napi-rs/canvas');
globalThis.document = { createElement: () => createCanvas(1, 1) };
globalThis.Image = class extends Image {
  set src(url) {
    try { super.src = readFileSync(new URL(url)); }
    catch (error) { queueMicrotask(() => this.onerror?.(error)); }
  }
};

const world = createLiveWorld({ w: 64, h: 64, surface: 12, rock: 28 });
world.underworldLayer = world.h;
function solid(x, y, type = 1) {
  const i = x * world.h + y, t = world.tiles;
  t.flags[i] = F_ACTIVE; t.type[i] = type; t.liquid[i] = 0;
}
function water(x, y, amount, extra = 0) {
  const i = x * world.h + y, t = world.tiles;
  t.flags[i] = (1 << F_LIQUID_SHIFT) | extra;
  t.type[i] = 0; t.liquid[i] = amount;
}
function halfWater(x, y, amount, type = 1) {
  const i = x * world.h + y, t = world.tiles;
  t.flags[i] = F_ACTIVE | F_HALF;
  t.type[i] = type; t.liquid[i] = amount;
}

// 池底与左右壁。
for (let x = 8; x <= 24; x++) for (let y = 27; y <= 36; y++) solid(x, y);
for (let y = 18; y <= 27; y++) { solid(8, y); solid(24, y); }

// 满液柱。
for (let x = 9; x <= 12; x++) for (let y = 20; y <= 26; y++) water(x, y, 255);
// 半格高的台阶：水面在格内 y=24 处（液量 128）。
for (let x = 13; x <= 16; x++) {
  water(x, 24, 128);
  for (let y = 25; y <= 26; y++) water(x, y, 255);
}
// 半砖上的水：半砖格自身带液体，水面在它上面那一格。
halfWater(17, 24, 128);
water(17, 23, 128);
for (let y = 25; y <= 26; y++) water(17, y, 255);
// 斜坡格上的水。
for (let x = 18; x <= 19; x++) for (let y = 20; y <= 26; y++) water(x, y, 255);
world.tiles.flags[18 * world.h + 26] |= F_ACTIVE;
world.tiles.slope[18 * world.h + 26] = 2;
// 孤立半砖水：只有半砖格自带液体，上方没有水（普通液体层根本不画它，
// 全靠 drawLiquidBehind，这类格子以前完全没有波浪）。
halfWater(21, 24, 128);
solid(21, 25); solid(21, 26); solid(22, 24); solid(20, 24);

const tops = [];
for (const [x, y] of [[9, 20], [12, 20], [13, 24], [16, 24], [17, 23], [18, 20], [19, 20]]) tops.push([x, y]);
const out = computeLiquid(world, 6, 16, 24, 20);
const by = new Map(out.map((o) => [o.x + ',' + o.y, o]));
for (const [x, y] of tops) {
  const L = by.get(x + ',' + y);
  assert.ok(L, '缺水格指令 ' + x + ',' + y);
  assert.equal(L.isSurface, true, '水面判定失效 ' + x + ',' + y);
}
// 池底那一排必须仍然不是水面（不能把整池都当水面）。
const bottom = by.get('10,26');
assert.ok(bottom && bottom.isSurface === false, '池底被误判为水面');

const cam = { x: 6, y: 16, z: 16 };
const width = 480, height = 400;
const tex = createTexRenderer(world, { liquidAnimation: false });
tex.setLightMode('C');
tex.setTime(12);
const canvas = createCanvas(width, height), g = canvas.getContext('2d');
function draw() {
  g.resetTransform();
  g.fillStyle = 'rgb(106,128,246)';
  g.fillRect(0, 0, width, height);
  g.scale(cam.z, cam.z);
  g.imageSmoothingEnabled = false;
  return tex.drawWorld(g, cam, width, height, null, 0);
}
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(Error('合成水池分块超时')), 12000);
  tex.onBuilt(() => {
    if (tex.coverage(cam, width, height).missing) return;
    clearTimeout(timer);
    tex.onBuilt(null);
    resolve();
  });
  draw();
});
assert.equal(tex.stats().failed, 0);

// 波浪高光：每个水面格都要画一条（drawWaves 用 fillRect 叠色）。
const proto = Object.getPrototypeOf(g);
const original = proto.fillRect;
let waveFills = 0;
const ys = new Set();
const cols = new Set();
proto.fillRect = function (x, y, w, h) {
  const style = String(this.fillStyle).toLowerCase().replace(/\s/g, '');
  if (style === '#aad7ff' || style === 'rgb(170,215,255)'
    || style === '#ffe1a0' || style === 'rgb(255,225,160)'
    || style === '#ffbe78' || style === 'rgb(255,190,120)'
    || style === '#dcbeff' || style === 'rgb(220,190,255)') {
    waveFills++; ys.add(Math.round(y * 16)); cols.add(Math.round(x * 16));
  }
  return original.call(this, x, y, w, h);
};
draw();
tex.drawWaves(g, cam, width, height, 0);
proto.fillRect = original;
assert.ok(waveFills >= tops.length, '波浪高光数量 ' + waveFills + ' < 水面格 ' + tops.length);
assert.ok(ys.size >= 2, '半格水面没有落在自己的水线高度上（只画了一层）：' + [...ys].join(','));
// 孤立半砖水（上方无水）必须也有高光，否则背水层永远静止。
assert.ok(cols.has(21 * 16), '孤立半砖水没有波浪高光：列 ' + [...cols].join(','));

// 接缝：满液与半格液交界处不许露背景色。
const bg = [106, 128, 246];
// 只扫「水面以下」的区域：半格水上方是空气，不能算露底。
const bounds = { x0: 9 * 16 + 6, x1: 20 * 16 - 6, y0: 24 * 16 + 12, y1: 27 * 16 - 2 };
let leaks = 0;
const img = g.getImageData(0, 0, width, height).data;
for (let py = bounds.y0; py < bounds.y1; py++) {
  for (let px = bounds.x0; px < bounds.x1; px++) {
    const o = (py * width + px) * 4;
    if (img[o] === bg[0] && img[o + 1] === bg[1] && img[o + 2] === bg[2]) leaks++;
  }
}
assert.equal(leaks, 0, '水面与物块之间露底 ' + leaks + ' 像素');

console.log('surface-wave OK: ' + tops.length + ' 个水面格（满液/半格/半砖/斜坡）均判为水面，'
  + waveFills + ' 条波浪高光，' + ys.size + ' 个水线高度，接缝露底 0 像素。');
