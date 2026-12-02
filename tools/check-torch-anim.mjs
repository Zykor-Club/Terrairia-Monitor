// 用浏览器同一套 Canvas2D 渲染器和实际贴图验证火把。使用项目已有的 Node Canvas。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createLiveWorld } from '../client/src/world/live.js';
import { COAT_INVISIBLE_BLOCK, F_ACTIVE, F_LIQUID_SHIFT } from '../client/src/world/wld.js';
import { createTexRenderer } from '../client/src/world/tex.js';
import { torchPhase, torchSeed, torchStep } from '../client/src/world/torch-anim.js';

const requireFromRender = createRequire(new URL('../node-render/package.json', import.meta.url));
const { createCanvas, Image } = requireFromRender('@napi-rs/canvas');
globalThis.document = { createElement: () => createCanvas(1, 1) };
globalThis.Image = class extends Image {
  set src(url) { super.src = readFileSync(fileURLToPath(url)); }
};

const t0 = 1000, t1 = t0 + 200;
const cam = { x: 4, y: 4, z: 16 }, w = 512, h = 224;
const fixture = (wet) => {
  const world = createLiveWorld({ w: 64, h: 64, surface: 24, rock: 40 });
  const { type, flags, frames, coat, liquid } = world.tiles;
  for (const [x, y, fx, style, hidden] of [[8, 8, 0, 0], [16, 8, 0, 0], [22, 8, 22, 14],
    [26, 8, 44, 22], [30, 8, 0, 23], [8, 13, 66, 0], [16, 13, 0, 0, true]]) {
    const i = x * world.h + y;
    type[i] = 4;
    flags[i] = F_ACTIVE;
    frames.stored[i] = 1;
    frames.x[i] = fx;
    frames.y[i] = style * 22;
    if (hidden) coat[i] = COAT_INVISIBLE_BLOCK;
  }
  if (wet) {
    for (let x = 6; x <= 10; x++) for (let y = 6; y <= 10; y++) {
      const i = x * world.h + y;
      flags[i] |= 1 << F_LIQUID_SHIFT;
      liquid[i] = 255;
    }
  }
  return world;
};

function newView() {
  const c = createCanvas(w, h);
  const g = c.getContext('2d');
  g.fillStyle = '#0b0b0c';
  g.fillRect(0, 0, w, h);
  g.setTransform(cam.z, 0, 0, cam.z, -cam.x * cam.z, -cam.y * cam.z);
  g.imageSmoothingEnabled = false;
  return g;
}

async function prepare(world, enabled) {
  const tex = createTexRenderer(world, { torchAnimation: enabled });
  tex.setLightMode('C');
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('分块构建超时')), 4000);
    tex.onBuilt(() => {
      if (tex.coverage(cam, w, h).missing !== 0) return;
      clearTimeout(timer);
      resolve();
    });
    tex.drawWorld(newView(), cam, w, h, null);
  });
  return tex;
}

function draw(tex, now) {
  const g = newView();
  tex.drawWorld(g, cam, w, h, null, now);
  return g;
}
const patch = (g, x, y) => g.getImageData((x - cam.x) * cam.z - 4, (y - cam.y) * cam.z - 4, 24, 24).data;

const animated = await prepare(fixture(false), true);
const off = await prepare(fixture(false), false);
const wet = await prepare(fixture(true), true);
const f0 = draw(animated, t0), f1 = draw(animated, t1);
const static0 = draw(off, t0), static1 = draw(off, t1);
assert.notDeepEqual(patch(f0, 8, 8), patch(f1, 8, 8), '同一个火把在 +200ms 要换像素');
assert.deepEqual(patch(f0, 8, 8), patch(draw(animated, t0), 8, 8), '同一时刻可重现');
assert.deepEqual(static0.getImageData(0, 0, w, h).data, static1.getImageData(0, 0, w, h).data, '关闭后整图不动');
assert(!off.needsTileAnimFrame(cam, w, h, t1), '关闭后不触发重绘');
assert(animated.needsTileAnimFrame(cam, w, h, t0));
assert(!animated.needsTileAnimFrame(cam, w, h, t0 + 1), '同一时间步只请求一次重绘');
assert(!animated.needsTileAnimFrame({ ...cam, x: 40 }, 128, h, t1), '火把离开视口后不请求重绘');

const a = torchSeed(8, 8), b = torchSeed(16, 8), step = torchStep(t0);
assert.notEqual(a, b, '不同格的种子应不同');
assert.notEqual(torchPhase(a, step), torchPhase(b, step), '样本火把同一时刻的档位应不同');
assert.notDeepEqual(patch(f0, 8, 8), patch(f0, 16, 8), '相同款式的两支火把应出现独立抖动');
for (const x of [22, 26, 30]) assert.notDeepEqual(patch(f0, x, 8), patch(f1, x, 8), '特殊颜色款也要换像素');
for (const x of [8, 16]) assert.deepEqual(patch(f0, x, 13), patch(static0, x, 13), '熄灭或隐藏的火把没有覆盖层');

const clipped = newView();
const clipW = 72;
const outside = clipped.getImageData(clipW, 0, w - clipW, h).data;
animated.drawTileAnimOverlay(clipped, cam, clipW, h, t0);
assert.deepEqual(outside, clipped.getImageData(clipW, 0, w - clipW, h).data, '视口外的 UI 像素不能被覆盖');
assert.notDeepEqual(clipped.getImageData(0, 0, clipW, h).data, newView().getImageData(0, 0, clipW, h).data);

const wet0 = patch(draw(wet), 8, 8), wet1 = patch(draw(wet, t0), 8, 8);
const dry0 = patch(draw(animated), 8, 8), dry1 = patch(f0, 8, 8);
let attenuated = 0;
for (let i = 0; i < dry0.length; i += 4) {
  const dry = dry1[i] - dry0[i], underwater = wet1[i] - wet0[i];
  if (dry < 15 || dry1[i] === 255) continue;
  assert(Math.abs(underwater - dry * 0.4) <= 3, '前景水应按 1 − 0.6 衰减火焰');
  attenuated++;
}
assert(attenuated > 10, '需要实际观察到水下火焰');
console.log(`check-torch-anim OK: +200ms、确定性、关闭静止、独立种子、三种特殊款、熄灭/隐藏、视口裁剪、水下遮挡（${attenuated} 像素）。`);
