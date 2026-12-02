// check-hell-seam.mjs —— 地狱/洞穴远景背景的竖纹（图七）回归
// 复现用户现场：平滑的地狱远景 + 洞穴层平铺图集，在分数缩放（z=6 → k=0.375）与
// dpr=1.5 下，旧画法（createPattern + 最近邻）每 96 世界 px 留一条 1 px 暗缝，
// 新画法（屏幕空间整数步长平铺 + 向右下多盖 1 px）没有。
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(new URL('../node-render/package.json', import.meta.url));
const { createCanvas, loadImage } = require('@napi-rs/canvas');

// —— 浏览器 API 垫片 ——
globalThis.document = { createElement: () => createCanvas(1, 1) };
const { Image: CanvasImage } = require('@napi-rs/canvas');
globalThis.Image = class extends CanvasImage {
  get naturalWidth() { return this.width; }
  get naturalHeight() { return this.height; }
  set src(v) {
    this._src = v;
    super.src = readFileSync(fileURLToPath(v));
    queueMicrotask(() => { if (this.onload) this.onload(); });
  }
  get src() { return this._src; }
};

const { createDepthBackground } = await import('../client/src/world/depth-background.js');

const world = { w: 800, h: 1200, worldSurface: 300, rockLayer: 500 };
let ready = 0;
const depth = createDepthBackground(world, () => { ready++; });

const W = 900, H = 640, DPR = 1.5;
const cam = { x: 200, y: 700, z: 6 };
const view = { w: W, h: H };

// 图是懒加载的（draw 时才 get），先空转几帧把它们全部拉起来。
for (let i = 0; i < 40; i++) {
  const cv = createCanvas(W * DPR, H * DPR);
  depth.draw(cv.getContext('2d'), cam, view, DPR, 1000, 'C', null);
  await new Promise((r) => setTimeout(r, 25));
}
if (!ready) { console.error('FAIL: 背景图一张都没加载'); process.exit(1); }

function render(legacy) {
  globalThis.__bgPattern = legacy;
  const cv = createCanvas(W * DPR, H * DPR);
  depth.draw(cv.getContext('2d'), cam, view, DPR, 1000, 'C', null);
  return cv;
}

function darkColumns(cv) {
  const g = cv.getContext('2d');
  const DW = cv.width, DH = cv.height;
  const D = g.getImageData(0, 0, DW, DH).data;
  const mean = new Float64Array(DW);
  for (let x = 0; x < DW; x++) {
    let s = 0;
    for (let y = 0; y < DH; y++) { const o = (y * DW + x) * 4; s += D[o] + D[o + 1] + D[o + 2]; }
    mean[x] = s / (DH * 3);
  }
  const mins = [];
  for (let x = 1; x < DW - 1; x++) if (mean[x] <= mean[x - 1] - 1.2 && mean[x] <= mean[x + 1] - 1.2) mins.push(x);
  return mins;
}

// 只看洞穴层（上半屏），地狱层另算
function crop(cv, y0, y1) {
  const c = createCanvas(cv.width, y1 - y0);
  c.getContext('2d').drawImage(cv, 0, y0, cv.width, y1 - y0, 0, 0, cv.width, y1 - y0);
  return c;
}

const cvA = crop(render(true), 0, Math.floor(H * DPR * 0.6));
const cvB = crop(render(false), 0, Math.floor(H * DPR * 0.6));
const before = darkColumns(cvA);
const after = darkColumns(cvB);
const gaps = (a) => a.slice(1).map((v, i) => v - a[i]);
const periodic = (a) => gaps(a).filter((g) => g >= 40 && g <= 70).length;

console.log('legacy dark columns: ' + before.length + ' (periodic ' + periodic(before) + ')');
console.log('new    dark columns: ' + after.length + ' (periodic ' + periodic(after) + ')');
console.log('legacy sample: ' + JSON.stringify(before.slice(0, 10)) + ' gaps ' + JSON.stringify(gaps(before).slice(0, 10)));

if (periodic(before) < 3) { console.error('FAIL: 旧画法没有复现竖纹，测试无效'); process.exit(1); }
if (periodic(after) >= 3) { console.error('FAIL: 新画法仍有周期竖纹'); process.exit(1); }
console.log('hell-seam OK: 旧画法 ' + before.length + ' 条暗列，新画法 ' + after.length + ' 条');


// 地狱远景单独用恒色贴图检验，免把原图岩石纹理认成平铺暗缝。
const { default: assert } = await import('node:assert/strict');
const { installDepthCanvas, imageBytes, paintDepth } = await import('./depth-background-test-utils.mjs');
const opaque = imageBytes(85, 102, '#267c96'), blank = imageBytes(86, 102, null);
installDepthCanvas(new Map(Array.from({length:5}, (_, i) => ['underworld/' + i + '.png', i ? blank : opaque])));
const hellWorld = { w: 4200, h: 2400, worldSurface: 380, rockLayer: 670 };
const hell = createDepthBackground(hellWorld), scene = { w: 960, h: 468 };
for (const [z, dpr] of [[10.2,1.5], [6,1.25], [16,1]]) {
  for (const phase of [0.03, 0.26, 0.51, 0.93]) {
    const at = { x: 2086 + phase, y: hell.info.caveEndPx / 16 + phase, z };
    paintDepth(hell, at, scene, dpr);
    await new Promise(resolve => setTimeout(resolve, 70));
    const cv = paintDepth(hell, at, scene, dpr), { width, height } = cv;
    const { data } = cv.getContext('2d').getImageData(0,0,width,height);
    let band = 0;
    for (let y = 0; y < height; y++) {
      let found = 0;
      for (let x = 0; x < width; x++) {
        const p = (y * width + x) * 4;
        found += Number(data[p] === 38 && data[p+1] === 124 && data[p+2] === 150);
      }
      if (!found) continue;
      assert.equal(found, width, '地狱图层暗列 z/dpr/phase/y=' + [z,dpr,phase,y]);
      band++;
    }
    assert.ok(band > 8, '自检未拍到地狱图层 '+[z, dpr, phase]);
  }
}
console.log('drawHell-seam OK: 3 缩放/DPR × 4 相位，0 暗列。');
