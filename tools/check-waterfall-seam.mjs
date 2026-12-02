// 用法：node tools/check-waterfall-seam.mjs [旧 waterfall.js 的文件 URL]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as current from '../client/src/world/waterfall.js';
const { createCanvas, loadImage } = createRequire(new URL('../node-render/package.json', import.meta.url))('@napi-rs/canvas');
const old = process.argv[2] ? await import(process.argv[2]) : null;

const artwork = {};
const flat = createCanvas(512, 40), f = flat.getContext('2d');
f.fillStyle = 'rgb(35,110,201)';
for (let i = 0; i < 16; i++) f.fillRect(i * 32 + 11, 24, 10, 16);
for (const type of [0, 1]) {
  artwork[type] = await loadImage(readFileSync(new URL('../client/assets/waterfall/' + type + '.png', import.meta.url)));
}
const pieces = Array.from({ length: 10 }, (_, i) => ({ role: 'shaft', x: 5, y: i + 2, dx: 80, dy: (i + 2) * 16,
  sx: 0, sy: 24, w: 32, h: 16, style: 0, alpha: 1, slow: false }));

function test(module, kind, artificial, scale, offset, flip, frame) {
  const cv = createCanvas(180, 260), g = cv.getContext('2d');
  g.fillStyle = '#ff00ff'; g.fillRect(0, 0, cv.width, cv.height);
  g.setTransform(scale, 0, 0, scale, -42.37, offset);
  module.configureWaterfalls({ images: { [kind]: artificial || artwork[kind] } });
  const instance = pieces.map(p => ({ ...p, style: kind, slow: kind === 1, flip }));
  let fractional = 0;
  const native = g.drawImage;
  g.drawImage = function (img, sx, sy, sw, sh, dx, dy, dw, dh) {
    const tr = this.getTransform(), y = dy * tr.d + tr.f;
    if (Math.abs(y - Math.round(y)) > 1e-4 || Math.abs(y + dh * tr.d - Math.round(y + dh * tr.d)) > 1e-4) fractional++;
    return native.call(this, img, sx, sy, sw, sh, dx, dy, dw, dh);
  };
  const now = frame * (kind === 1 ? 7 : 3) * 1000 / 60;
  assert.equal(module.drawWaterfalls(g, {}, 0, 0, 30, 30, now, { pieces: instance }), instance.length);
  // 选源图每段共同的实心中央列。比较两侧颜色，单独扣除原图第一/末行的色差。
  const img = artificial || artwork[kind];
  const source = createCanvas(img.width, img.height).getContext('2d');
  source.drawImage(img, 0, 0);
  const first = source.getImageData(frame * 32, 24, 32, 1).data;
  const last = source.getImageData(frame * 32, 39, 32, 1).data;
  let core = -1, mean = 0, count = 0;
  for (let i = 0; i < 32; i++) {
    if (first[i * 4 + 3] !== 255 || last[i * 4 + 3] !== 255) continue;
    let solid = true;
    for (let y = 24; y < 40; y++) if (source.getImageData(frame * 32 + i, y, 1, 1).data[3] !== 255) solid = false;
    if (solid && (core < 0 || Math.abs(16 - i) < Math.abs(16 - core))) core = i;
  }
  assert.ok(core >= 0, '图集没有连续柱心');
  const left = Math.round(5 * scale - 42.37), right = Math.round(7 * scale - 42.37);
  const local = flip ? 31 - core : core;
  const xx = Math.floor(left + (local + 0.5) * (right - left) / 32);
  if (!artificial) {
    // 低于 1:1 时最近邻可能选中相邻的原始列。使用渲染后该像素实际对应的源列核对。
    let sampled = Math.floor((xx + 0.5 - left) * 32 / (right - left));
    if (flip) sampled = 31 - sampled;
    core = sampled;
  }
  let holes = 0;
  for (let i = 1; i < instance.length; i++) {
    const y = Math.round((i + 2) * scale + offset);
    const a = g.getImageData(xx, y - 1, 1, 1).data, b = g.getImageData(xx, y, 1, 1).data;
    if ([a,b].some(p => p[0] === 255 && p[1] === 0 && p[2] === 255)) holes++;
    for (let c = 0; c < 3; c++) {
      const raw = first[core * 4 + c] - last[core * 4 + c];
      mean += Math.abs((b[c] - a[c]) - raw); count++;
    }
  }
  return { fractional, holes, mean: mean / count };
}
const all = [], real = [];
for (const scale of [10.2, 16, 16 * 1.25]) for (const flip of [false, true]) for (const offset of [0.2, 0.48, 0.76]) {
  const sample = test(current, 0, flat, scale, offset, flip, 0);
  assert.deepEqual(sample, { fractional: 0, holes: 0, mean: 0 });
  all.push(sample);
}
for (const kind of [0, 1]) for (const flip of [false, true]) for (const frame of [0, 3, 9, 15]) {
  const sample = test(current, kind, null, 16, 0.27, flip, frame);
  assert.equal(sample.holes, 0);
  assert.ok(sample.mean <= 1, JSON.stringify({ kind, flip, frame, ...sample }));
  real.push(sample);
}
if (old) {
  const sample = test(old, 0, flat, 10.2, 0.48, false, 0);
  assert.ok(sample.fractional > 0, '旧实现应显示独立分数边界');
  console.log('旧路径负对照', JSON.stringify(sample));
}
console.log('waterfall-seam OK: ' + all.length + ' 组分数相位 + ' + real.length
  + ' 组真实水/岩浆帧，0 露底，去除图集固有调色后的平均边界 ΔRGB ≤ 1。');
