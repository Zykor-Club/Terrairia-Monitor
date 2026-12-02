// node tools/check-depth-transition.mjs [West.wld] [输出 PNG 路径] [Chromium 新 PNG] [Chromium 旧 PNG]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createDepthBackground } from '../client/src/world/depth-background.js';
import { parseWorld } from '../client/src/world/wld.js';
import { installDepthCanvas, paintDepth, imageBytes, createCanvas, loadImage } from './depth-background-test-utils.mjs';

function longestEdge(canvas, y0, y1) {
  const { width, height } = canvas, g = canvas.getContext('2d');
  const pixels = g.getImageData(0, 0, width, height).data;
  let max = 0;
  for (let y = Math.max(1, y0); y < Math.min(height, y1); y++) {
    let run = 0, last = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4, j = i - width * 4;
      const d = Math.max(...[0,1,2].map(c => Math.abs(pixels[i+c] - pixels[j+c])));
      const sign = Math.sign(pixels[i] + pixels[i+1] + pixels[i+2] - pixels[j] - pixels[j+1] - pixels[j+2]);
      run = d >= 18 && sign ? (last === sign ? run + 1 : 1) : 0;
      last = sign;
      max = Math.max(max, run);
    }
  }
  return max;
}

const view = { w: 960, h: 420 };
const assets = new Map();
for (const id of [2,3,6,125,185]) assets.set('background/' + id + '.png', imageBytes(160,
  id === 125 ? 288 : id === 6 || id === 185 ? 48 : 96, '#757a7b'));
for (let i = 0; i < 5; i++) assets.set('underworld/' + i + '.png', imageBytes(124, i ? 92 : 960, i ? null : '#991013'));
installDepthCanvas(assets);
const world = { w: 512, h: 2400, worldSurface: 300, rockLayer: 750,
  tiles: { type: new Uint16Array(512 * 2400), flags: new Uint8Array(512 * 2400), wall: new Uint16Array(512 * 2400) } };
for (let x = 0; x < world.w; x++) if (x % 25 < 9) {
  for (let y = 2180; y <= 2210; y++) world.tiles.wall[x * world.h + y] = 15;
}
const depth = createDepthBackground(world), cam = { x: 170, y: 2183.125, z: 16 };
paintDepth(depth, cam, view);
await new Promise(resolve => setTimeout(resolve, 60));
const fixed = paintDepth(depth, cam, view);
const before = fixed.getContext('2d').getImageData(0,0,1,1).data;
const bottom = fixed.getContext('2d').getImageData(0,fixed.height-1,1,1).data;
assert.notDeepEqual(before, bottom, '过渡应实际覆盖不同背景');
const seam = longestEdge(fixed, 1, fixed.height);
assert.ok(seam < 200, '合成跨地狱边缘连续 ' + seam + ' px');
const raw = paintDepth(depth, cam, view);
const g = raw.getContext('2d');
g.fillStyle = '#472f1e'; g.fillRect(0, 0, view.w, 256);
g.fillStyle = '#991013'; g.fillRect(0, 256, view.w, view.h - 256);
assert.equal(longestEdge(raw, 251, 261), view.w, '旧水平截断负对照');

if (process.argv[2]) {
  installDepthCanvas();
  const actual = parseWorld(readFileSync(process.argv[2])), renderer = createDepthBackground(actual);
  const at = { x:1991-view.w/32,y:2196-view.h/32,z:16 };
  paintDepth(renderer, at, view);
  await new Promise(resolve => setTimeout(resolve, 80));
  const image = paintDepth(renderer, at, view);
  const local = longestEdge(image, Math.floor((2186-at.y)*at.z), Math.ceil((2210-at.y)*at.z));
  assert.ok(local < 200, 'West (1991,2196) 连续边 ' + local + ' px');
  if (process.argv[3]) writeFileSync(process.argv[3], image.toBuffer('image/png'));
  console.log('West (1991,2196) 16× 最长高对比水平连通边 ' + local + ' px');
}
console.log('depth-transition OK: 横截负对照 ' + view.w + ' px；合成新路径 ' + seam + ' px。');

if (process.argv[4]) {
  async function screenshot(path) {
    const image = await loadImage(readFileSync(path));
    const canvas = createCanvas(image.width, image.height);
    canvas.getContext('2d').drawImage(image, 0, 0);
    // Chromium 机位：中心 (1991,2196)、16×、DPR 1，不包含页面 UI。
    const y = image.height / 2;
    return longestEdge(canvas, Math.floor(y - 160), Math.ceil(y + 224));
  }
  const after = await screenshot(process.argv[4]);
  assert.ok(after < 200, 'Chromium 交界出现 ' + after + ' px 连续水平边');
  if (process.argv[5]) {
    const before = await screenshot(process.argv[5]);
    assert.ok(before >= 200, 'Chromium 旧图应复现连续水平边');
    console.log('Chromium 实景连续水平边 ' + before + ' → ' + after + ' px。');
  }
}
