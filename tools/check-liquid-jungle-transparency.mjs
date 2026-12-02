// 用法：node tools/check-liquid-jungle-transparency.mjs [West.wld]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createLiveWorld } from '../client/src/world/live.js';
import { computeLiquid } from '../client/src/world/liquid.js';
import { createTexRenderer } from '../client/src/world/tex.js';
import { applyLavaBurn, F_ACTIVE, F_LIQUID_SHIFT, parseWorld } from '../client/src/world/wld.js';

const { createCanvas, Image } = createRequire(new URL('../node-render/package.json', import.meta.url))('@napi-rs/canvas');
globalThis.document = { createElement: () => createCanvas(1, 1) };
globalThis.Image = class extends Image {
  set src(url) {
    try { super.src = readFileSync(new URL(url)); }
    catch (error) { queueMicrotask(() => this.onerror?.(error)); }
  }
};

const width = 848, height = 592;
const background = [80, 128, 160];
const maxDelta = (a, b) => Math.max(...a.slice(0, 3).map((v, c) => Math.abs(v - b[c])));
const px = (canvas, x, y) => [...canvas.getContext('2d').getImageData(x, y, 1, 1).data];
const cell = (world, x, y) => x * world.h + y;
const isBody = L => L && L.type === 0 && L.sx === 16 && L.sy === 48 && !L.isSurface
  && L.opacity === 1 && L.sw === 16 && L.sh === 16 && L.ox === 0 && L.oy === 0;

async function render(world, cam, mode, animate = false, w = width, h = height) {
  const tex = createTexRenderer(world, { torchAnimation: animate, liquidAnimation: animate, waterfall: true });
  tex.setLightMode(mode);
  tex.setTime(12);
  const canvas = createCanvas(w, h), ctx = canvas.getContext('2d');
  const draw = bg => {
    ctx.resetTransform();
    ctx.clearRect(0, 0, w, h);
    if (bg) {
      ctx.fillStyle = 'rgb(' + bg.join(',') + ')';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.setTransform(cam.z, 0, 0, cam.z, -cam.x * cam.z, -cam.y * cam.z);
    ctx.imageSmoothingEnabled = false;
    tex.drawWorld(ctx, cam, w, h, null, 0);
  };
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('视口未就绪 ' + JSON.stringify(cam))), 16000);
    function update() {
      draw();
      if (tex.coverage(cam, w, h).missing) return;
      clearTimeout(timeout);
      tex.onBuilt(null);
      resolve();
    }
    tex.onBuilt(update);
    update();
  });
  assert.equal(tex.stats().failed, 0);
  const at = (x, y, ox = 8, oy = 8) => px(canvas,
    Math.floor((x - cam.x) * cam.z + ox * cam.z / 16),
    Math.floor((y - cam.y) * cam.z + oy * cam.z / 16));
  return { tex, draw, at };
}

const worldPath = process.argv[2] ?? join(homedir(), 'Documents', 'My Games', 'Terraria', 'Worlds', 'West.wld');
const bytes = readFileSync(worldPath);
const world = parseWorld(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
assert.equal(world.name, 'SourceMap');
applyLavaBurn(world);
const { liquid, flags, type } = world.tiles;
const body = new Map(computeLiquid(world, 1128, 436, 46, 47).map(L => [cell(world, L.x, L.y), L]));
const cam = { x: 1120.38, y: 440.63, z: 16 };
const results = [];
for (const [mode, animate] of [['B', false], ['C', false], ['B', true]]) {
  const { tex, draw, at } = await render(world, cam, mode, animate);
  draw();
  let samples = 0, surface = 0, comparable = 0;
  const selected = [];
  for (let x = 1140; x <= 1163; x++) for (let y = 448; y <= 475; y++) {
    const i = cell(world, x, y), L = body.get(i);
    if (liquid[i] === 0) continue;
    if (L?.isSurface) {
      surface++;
      assert.notEqual(liquid[i - 1], 255, '满水下误选水面 ' + x + ',' + y);
    }
    if (!isBody(L) || liquid[i] !== 255 || (flags[i] & F_ACTIVE)) continue;
    const pixel = at(x, y);
    assert.equal(pixel[3], 153, JSON.stringify({ mode, x, y, pixel }));
    selected.push([x,y]);
    samples++;
  }

  // 两次取样分离覆盖率与实际颜色。相同液量、图集、透明背景下的共享边逐像素比较，
  // 水面线、地形精灵或背景墙改变时由各自的回归覆盖。
  const clean = new Set(selected.map(([x,y]) => cell(world,x,y)));
  const pairs = [];
  for (const [x,y] of selected) {
    for (const [dx,dy] of [[1,0],[0,1]]) {
      if (!clean.has(cell(world,x+dx,y+dy))) continue;
      const left = [x,y,dx ? 15 : 8,dy ? 15 : 8];
      const right = [x+dx,y+dy,dx ? 0 : 8,dy ? 0 : 8];
      // 独立动画精灵伸入相邻格的像素也是实体遮挡。
      if (at(...left)[3] !== 153 || at(...right)[3] !== 153) continue;
      pairs.push({ left, right });
    }
  }
  draw(background);
  let maxEdge = 0;
  for (const { left, right } of pairs) {
    const a = at(...left), b = at(...right);
    const delta = maxDelta(a, b);
    assert.ok(delta <= 6, JSON.stringify({ mode, animate, left, right, a, b, delta }));
    maxEdge = Math.max(delta, maxEdge);
    comparable++;
  }
  assert.ok(samples > 200 && comparable > 300, '真实池身对照不足');
  assert.equal(type[cell(world,1152,456)], 52, '同格物件为藤蔓');
  assert.equal(liquid[cell(world,1152,456)], 255);
  assert.equal(liquid[cell(world,1153,457)], 0, '邻格是干地形');
  const debug = await tex.debugLiquidMasks(18, 7);
  const lx = (1152 % 64) * 16 + 8, ly = (456 % 64) * 16 + 8;
  const behind = px(debug.behind, lx, ly), normal = px(debug.normal, lx, ly);
  assert.equal(behind[3], 0, '藤蔓位不该走斜坡背水');
  assert.equal(normal[3], 153, '藤蔓位普通水层按 0.6 绘制');
  results.push({ mode, animate, samples, surface, pairs: comparable, maxEdge, behind: behind.join('/'), normal: normal.join('/') });
}

const fixture = createLiveWorld({ w: 64, h: 64, surface: 25, rock: 46 });
const t = fixture.tiles;
for (let x = 12; x <= 28; x++) for (let y = 33; y < 42; y++) {
  const i = cell(fixture,x,y);
  t.flags[i] = 1 << F_LIQUID_SHIFT;
  t.liquid[i] = 255;
}
for (let dx = 0; dx < 3; dx++) for (let dy = 0; dy < 3; dy++) {
  const i = cell(fixture, 20 + dx, 36 + dy);
  t.flags[i] |= F_ACTIVE;
  t.type[i] = 219;
  t.frames.stored[i] = 1;
  t.frames.x[i] = dx * 18;
  t.frames.y[i] = dy * 18;
}
const scene = { x: 10.31, y: 31.67, z: 16 };
const on = await render(fixture, scene, 'B', true, 350, 240);
const off = await render(fixture, scene, 'B', false, 350, 240);
assert.ok(on.tex.debugChunk('0,0').front, '合成样本必须建出 wetMask 前景层');
assert.equal(Boolean(off.tex.debugChunk('0,0').front), false);
on.draw(background); off.draw(background);
const fgDelta = maxDelta(on.at(19,37),off.at(19,37));
assert.ok(fgDelta <= 3, '前景分流调色不同：' + fgDelta);
console.table(results);
console.log('liquid-jungle-transparency OK: 真实水体边界 ΔRGB≤6，前景开关 ΔRGB=' + fgDelta + '。');
