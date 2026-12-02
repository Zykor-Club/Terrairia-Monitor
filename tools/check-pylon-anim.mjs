import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createLiveWorld } from '../client/src/world/live.js';
import { pylonCrystalFrame, pylonStyle } from '../client/src/world/tile-anim.js';
import { parseWorld } from '../client/src/world/wld.js';
import { atlas, installCanvas, pairedTiming, put, rig } from './tile-animation-test-utils.mjs';

const [assetDir, save, pngPrefix] = process.argv.slice(2);
installCanvas(assetDir, {
  'extra/181.png': atlas(420, 368, g => {
    for (let s = 0; s < 11; s++) for (let r = 0; r < 8; r++) {
      g.fillStyle = 'rgb(' + (70 + r * 24) + ',120,' + (130 + s * 9) + ')';
      g.fillRect((s + 3) * 30 + 3, r * 46 + 2, 24, 42);
    }
  }),
});

assert.equal(pylonStyle(54 * 8, 0), 8);
for (const [fx, fy] of [[18, 0], [0, 18], [-54, 0], [54 * 11, 0]]) assert.equal(pylonStyle(fx, fy), -1);
for (let row = 0; row < 8; row++) {
  const f = pylonCrystalFrame(420, 368, 8, 20, 20, (row * 8 + 24 + 0.1) * 1000 / 60, true);
  assert.deepEqual([f.sx, f.sy, f.sw, f.sh], [330, row * 46, 30, 46]);
}
const start = pylonCrystalFrame(420, 368, 0, 40, 23, 0, true);
const next = pylonCrystalFrame(420, 368, 0, 41, 23, 0, true);
assert.deepEqual([start.sy, next.sy], [322, 0], '相邻锚点使用世界坐标相位');
const peak = pylonCrystalFrame(420, 368, 0, 40, 23, 1250, true);
assert.deepEqual([peak.x, peak.y, peak.radius, peak.glow], [24, 28, 8, 0.1]);

const world = save ? parseWorld(readFileSync(save)) : createLiveWorld({ w: 64, h: 64, surface: 30, rock: 40 });
if (!save) {
  for (let dx = 0; dx < 3; dx++) for (let dy = 0; dy < 4; dy++) {
    put(world, 6 + dx, 7 + dy, 597, dx * 18, dy * 18);
    put(world, 23 + dx, 7 + dy, 597, 8 * 54 + dx * 18, dy * 18);
  }
  put(world, 10, 7, 597, 54, 0); // 缺中心的损坏晶塔
  put(world, 12, 7, 617, 0, 0); // 大师奖杯底座
}
const cam = save ? { x: 2036, y: 501, z: 16 } : { x: 4, y: 4, z: 16 };
if (save) for (const x of [2041, 2050]) assert.equal(world.tiles.type[x * world.h + 506], 597, save + ' ' + x + ',506');
const on = rig(world, cam, { light: 'B' }), off = rig(world, cam, { enabled: false, light: 'B' });
await on.warm();
await off.warm();
assert.equal(on.tex.needsTileAnimFrame(), false);
assert.equal(on.tex.needsTileAnimFrame({ x: 0, y: 0, z: Infinity }, 320, 224, 1), false);
assert.equal(on.tex.needsTileAnimFrame(cam, 320, 224, 120), true);
assert.equal(off.tex.needsTileAnimFrame(cam, 320, 224, 120), false);
for (const [r, active] of [[on, true], [off, false]]) {
  let halos = 0;
  const inner = r.g.drawImage.bind(r.g);
  r.g.drawImage = (img, ...args) => {
    if (img.__key === 'extra/181' && r.g.globalCompositeOperation === 'lighter') halos++;
    inner(img, ...args);
  };
  r.draw(0);
  assert.equal(halos, 12, '每塔 6 个辉光，缺中心和 617 不画 ' + JSON.stringify(cam));
  const first = r.pixels(), outside = r.pixels(320, 0, 16, 240);
  if (active && pngPrefix) writeFileSync(pngPrefix + '-000.png', r.g.canvas.toBuffer('image/png'));
  r.draw(200);
  assert.equal(r.pixels().equals(first), !active, '晶塔时钟 ' + JSON.stringify(cam));
  assert.deepEqual(r.pixels(320, 0, 16, 240), outside, '晶塔在视口边缘裁剪');
  if (active && pngPrefix) writeFileSync(pngPrefix + '-200.png', r.g.canvas.toBuffer('image/png'));
  r.g.drawImage = inner;
}
console.log('check-pylon-anim OK: 8 个源矩形、坐标相位、双塔、缺中心、617、静止开关、裁剪、无参及 B 光场；'
  + pairedTiming(on, off) + (save ? '；Dev.wld (2041,506)/(2050,506)' : ''));
