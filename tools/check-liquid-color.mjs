// 用法：node tools/check-liquid-color.mjs [合成样本输出目录]
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createLiveWorld } from '../client/src/world/live.js';
import { createTexRenderer } from '../client/src/world/tex.js';
import { computeLiquid } from '../client/src/world/liquid.js';
import { F_ACTIVE, F_LIQUID_SHIFT } from '../client/src/world/wld.js';

const { createCanvas, Image, loadImage } = createRequire(new URL('../node-render/package.json', import.meta.url))('@napi-rs/canvas');
globalThis.document = { createElement: () => createCanvas(1, 1) };
globalThis.Image = class extends Image {
  set src(url) {
    try { super.src = readFileSync(new URL(url)); }
    catch (error) { queueMicrotask(() => this.onerror?.(error)); }
  }
};

const width = 480, height = 864, cam = { x: 0, y: 0, z: 16 };
const bg = [106, 128, 246];
const unit = 16;
const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const fixture = createLiveWorld({ w: 64, h: 64, surface: 12, rock: 28 });
fixture.underworldLayer = fixture.h; // 小世界不提前进入原版的地狱环境光范围。
function fill(world, x, y, amount) {
  const i = x * world.h + y;
  const t = world.tiles;
  t.flags[i] = amount < 0 ? F_ACTIVE : 1 << F_LIQUID_SHIFT;
  t.type[i] = amount < 0 ? 1 : 0;
  t.liquid[i] = Math.max(0, amount);
}
for (const y0 of [3, 13, 43]) {
  for (let x = 10; x <= 20; x++) {
    for (let y = y0; y < y0 + 7; y++) fill(fixture, x, y, 255);
  }
}
fill(fixture, 21, 46, -1);
fixture.tiles.slope[21 * fixture.h + 46] = 2;
const checks = [['日照', 15, 6], ['地表下', 15, 16], ['洞穴', 15, 46]];
const atlas = await loadImage(readFileSync(new URL('../client/assets/water/0.png', import.meta.url)));
const ag = createCanvas(atlas.width, atlas.height).getContext('2d');
ag.drawImage(atlas, 0, 0);

function assertRgb(expected, observed, label) {
  assert.equal(observed[3], 255, label + ' 输出 alpha');
  for (let c = 0; c < 3; c++) {
    assert.ok(Math.abs(observed[c] - expected[c]) <= 3, label + ' RGB ' + observed + ' ≠ ' + expected + ' ±3');
  }
}
async function render(world, mode, animated = false) {
  const tex = createTexRenderer(world, { liquidAnimation: animated });
  tex.setLightMode(mode);
  tex.setTime(12);
  const canvas = createCanvas(width, height), g = canvas.getContext('2d');
  const draw = () => {
    g.resetTransform();
    g.fillStyle = 'rgb(' + bg.join(',') + ')';
    g.fillRect(0, 0, width, height);
    g.scale(cam.z, cam.z);
    g.imageSmoothingEnabled = false;
    return tex.drawWorld(g, cam, width, height, null, 0);
  };
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('合成水池分块超时: ' + mode)), 12000);
    tex.onBuilt(() => {
      if (tex.coverage(cam, width, height).missing) return;
      clearTimeout(timer);
      tex.onBuilt(null);
      resolve();
    });
    draw();
  });
  assert.equal(tex.stats().failed, 0);
  return { canvas, g, tex, stats: draw() };
}

const rows = [], byMode = new Map();
const geom = computeLiquid(fixture, 0, 0, 30, 54);
for (const mode of ['A', 'B', 'C']) {
  const r = await render(fixture, mode);
  byMode.set(mode, r);
  const field = mode === 'C' ? null : r.tex.debugLight(0, 0, fixture.w, fixture.h);
  const lighting = field?.rawCanvas.getContext('2d');
  for (const [name, x, y] of checks) {
    const L = geom.find(v => v.x === x && v.y === y);
    assert.ok(L && !L.isSurface && L.sw === 16 && L.sh === 16 && L.opacity === 1);
    const [sr, sg, sb, a] = ag.getImageData(L.sx + 8, L.sy + 8, 1, 1).data;
    assert.equal(a, 255, name + ' 应为不透明图集纹素');
    const raw = lighting ? [...lighting.getImageData(x, y, 1, 1).data].slice(0, 3) : [255, 255, 255];
    // LiquidRenderer.cs:651–672：满水 foreground opacity=0.6，贴图先乘原始光。
    // 相邻光场平坦或缓变，在世界格中心核对。测试底色为预先填好的不透明 RGB。
    const expected = [sr, sg, sb].map((texel, c) => Math.round(0.6 * texel * raw[c] / 255 + 0.4 * bg[c]));
    const actual = [...r.g.getImageData(x * unit + 8, y * unit + 8, 1, 1).data];
    assertRgb(expected, actual, mode + '/' + name + '@' + x + ',' + y);
    const curved = field ? [...field.px.slice((y * fixture.w + x) * 4, (y * fixture.w + x) * 4 + 3)] : raw;
    if (mode === 'B' && name === '地表下') assert.ok(curved.some((v, c) => v - raw[c] > 10), '必须覆盖 B 提亮明显的水格');
    rows.push({ mode, sample: name, raw: raw.join('/'), curved: curved.join('/'),
      expected: expected.join('/'), actual: actual.slice(0, 3).join('/') });
  }
  if (out) writeFileSync(join(out, 'node-' + mode + '.png'), r.canvas.toBuffer('image/png'));
}
for (const [, x, y] of checks) {
  const p = mode => [...byMode.get(mode).g.getImageData(x * unit + 8, y * unit + 8, 1, 1).data];
  assert.deepEqual(p('A'), p('B'), '纯水底色不吃 B 档 gamma: ' + x + ',' + y);
}

// 背水开口和普通水共享配色。无墙斜坡在光照后从实体下面合成，格内实体仍应遮挡。
const waterEdge = mode => [...byMode.get(mode).g.getImageData(21 * unit + 1, 46 * unit + 4, 1, 1).data];
const edgeRaw = byMode.get('A').tex.debugLight(0, 0, fixture.w, fixture.h).rawCanvas.getContext('2d').getImageData(20, 45, 2, 2).data;
// Canvas 的光场像素中心在格心。采样坡口 (1,4)，位于四个格心之间。
const u = 0.5 + 1.5 / unit, v = 0.5 + 4.5 / unit;
const expectedEdge = [9, 61, 191].map((texel, c) => {
  const top = edgeRaw[c] * (1 - u) + edgeRaw[c + 4] * u;
  const bottom = edgeRaw[c + 8] * (1 - u) + edgeRaw[c + 12] * u;
  return Math.round(0.4 * bg[c] + 0.6 * texel * (top * (1 - v) + bottom * v) / 255);
});
for (const mode of ['A', 'B']) assertRgb(expectedEdge, waterEdge(mode), mode + '/地下右斜坡开口');
assert.deepEqual(waterEdge('A'), waterEdge('B'));
assertRgb([48, 88, 213], waterEdge('C'), 'C/地下右斜坡开口');
const drySlope = [...byMode.get('C').g.getImageData(21 * unit + 13, 46 * unit + 13, 1, 1).data];
assert.ok(drySlope[2] < 160, '实体仍遮挡背水');
console.log('地下面水斜坡开口 A/B/C', ['A', 'B', 'C'].map(m => waterEdge(m).slice(0, 3).join('/')).join(' | '));

const ripple = createLiveWorld({ w: 64, h: 64, surface: 4, rock: 32 });
ripple.underworldLayer = ripple.h;
const shape = [[12,13,73],[13,12,111],[13,13,165],[13,15,62],[13,16,203],[13,17,227],
  [14,12,137],[14,14,82],[14,15,-1],[14,16,171],[15,12,-1],[15,13,249],[15,15,42],
  [15,17,204],[16,13,87],[16,14,-1],[17,12,131],[17,14,230],[17,16,94],[17,17,-1]];
for (const [x,y,n] of shape) fill(ripple, x, y + 20, n);
const animated = await render(ripple, 'B', true), still = await render(ripple, 'B');
assert.ok(animated.stats.liquidCells > 0, '必须命中生产动画层');
const list = animated.tex.debugChunk('0,0').waterMotion.items;
let motionSamples = 0;
for (const L of list) {
  if (ripple.tiles.flags[L.x * ripple.h + L.y] & F_ACTIVE) continue;
  const { data } = ag.getImageData(L.sx, L.sy, L.sw, L.sh);
  for (let y = 1; y + 1 < L.sh; y++) for (let x = 1; x + 1 < L.sw; x++) {
    if (data[(y * L.sw + x) * 4 + 3] !== 255) continue;
    const sx = L.x * unit + L.ox + x, sy = L.y * unit + L.oy + y;
    const a = [...animated.g.getImageData(sx, sy, 1, 1).data];
    const b = [...still.g.getImageData(sx, sy, 1, 1).data];
    assertRgb(b, a, '静态和动画的 t=0 @' + sx + ',' + sy);
    motionSamples++;
  }
}
assert.ok(motionSamples > 100, '动画像素取样不足');
console.table(rows);
if (out) writeFileSync(join(out, 'node-samples.json'), JSON.stringify(rows, null, 2) + '\n');
console.log('liquid-color OK: 9 组模式×光场对照（±3），静态/动画同帧 ' + motionSamples + ' 像素。');
