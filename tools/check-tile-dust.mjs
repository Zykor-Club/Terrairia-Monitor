import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createLiveWorld } from '../client/src/world/live.js';
import { createTexRenderer } from '../client/src/world/tex.js';
import { F_ACTIVE } from '../client/src/world/wld.js';
import { createTileDustStamps, DUST_LIMIT, dustFrame, sampleTileDust, tileDustEmitter, TORCH_DUST_IDS } from '../client/src/world/tile-anim.js';

const require = createRequire(new URL('../node-render/package.json', import.meta.url));
const { createCanvas, Image, loadImage } = require('@napi-rs/canvas');
globalThis.document = { createElement: () => createCanvas(1, 1) };
globalThis.Image = class extends Image {
  set src(url) { super.src = readFileSync(new URL(url)); }
};
assert.equal(TORCH_DUST_IDS.length, 24);
assert.deepEqual(dustFrame(6, 0), [60, 0, 8, 8]);
assert.deepEqual(dustFrame(31, 1), [310, 10, 8, 8]);
assert.deepEqual(dustFrame(43, 2), [430, 20, 8, 8]);
assert.deepEqual(dustFrame(310, 2), [100, 110, 8, 8]);
assert.equal(tileDustEmitter(4, 66, 0, 8, 8), null);
assert.equal(tileDustEmitter(215, 0, 36, 16, 8), null);
assert.equal(tileDustEmitter(12, 18, 0, 24, 8), null);
const fixture = createLiveWorld({ w: 64, h: 64, surface: 12, rock: 20 });
const targets = [[4, 8, 12], [215, 20, 12], [12, 34, 12]];
const emitters = targets.map(([id, x, y]) => {
  const i = x * fixture.h + y;
  fixture.tiles.flags[i] = F_ACTIVE;
  fixture.tiles.type[i] = id;
  fixture.tiles.frames.stored[i] = 1;
  return tileDustEmitter(id, 0, 0, x, y);
});
const sample = (emitter, tick) => {
  const particles = [];
  sampleTileDust(emitter, tick, (...p) => particles.push(p));
  return particles;
};
const active = new Map();
for (const e of emitters) {
  const tag = e.kind + ' (' + e.x + ',' + e.y + ')';
  const ids = new Set();
  let when = null;
  for (let tick = 0; tick <= 200; tick += 2) {
    const samples = sample(e, tick);
    assert.deepEqual(samples, sample(e, tick), tag + ' tick=' + tick + ' 确定性');
    for (const [id, variant, , x, y, size, alpha] of samples) {
      ids.add(id);
      assert(variant >= 0 && variant < 3 && Math.abs(x) < 64 && Math.abs(y) < 64 && size > 0 && alpha > 0 && alpha <= 1, tag + ' 粒子范围');
    }
    if (samples.length && when === null) when = tick;
  }
  assert.deepEqual([...ids].sort((a, b) => a - b), e.kind === 215 ? [6, 31] : [e.id], tag);
  active.set(e.kind, when);
}
assert(sample({ ...emitters[2], shine: 0 }, active.get(12)).length === 0, '黑暗不会触发生命水晶闪点');
assert.notEqual(tileDustEmitter(4, 0, 0, 9, 12).seed, emitters[0].seed);

async function renderer(dustAnimation) {
  const tex = createTexRenderer(fixture, { dustAnimation });
  tex.setLightMode('C');
  const g = createCanvas(768, 416).getContext('2d');
  const cam = { x: 4, y: 2, z: 16 };
  const draw = (tick, width = 768) => {
    g.resetTransform();
    g.fillStyle = '#141622';
    g.fillRect(0, 0, 768, 416);
    g.setTransform(cam.z, 0, 0, cam.z, -cam.x * cam.z, -cam.y * cam.z);
    g.imageSmoothingEnabled = false;
    tex.drawWorld(g, cam, width, 416, null, (tick + 0.25) * 1000 / 60);
    return g;
  };
  await new Promise((ok, fail) => {
    const timeout = setTimeout(() => fail(Error('粒子测试夹具分块构建超时 (8,12)/(20,12)/(34,12)')), 12000);
    tex.onBuilt(() => {
      if (tex.coverage(cam, 768, 416).missing) return;
      tex.onBuilt(null);
      clearTimeout(timeout);
      ok();
    });
    draw(0);
  });
  assert.equal(tex.stats().failed, 0);
  return { draw, tex, cam };
}
const on = await renderer(true), off = await renderer(false);
for (const [type, x, y] of targets) {
  const tick = active.get(type);
  const color = g => g.getImageData((x - 7) * 16, (y - 6) * 16, 112, 112).data;
  const frame = color(on.draw(tick));
  const freeze = color(off.draw(tick));
  assert.notDeepEqual(frame, freeze, type + ' 在 (' + x + ',' + y + ') 未画粒子');
  assert.deepEqual(frame, color(on.draw(tick)), type + ' 粒子应可复现');
  assert.deepEqual(freeze, color(off.draw(tick + 12)), type + ' 关闭后静止');
}
const width = 60;
assert.deepEqual(on.draw(active.get(4), width).getImageData(width, 0, 768 - width, 416).data,
  off.draw(active.get(4), width).getImageData(width, 0, 768 - width, 416).data, '粒子不得越出视口');
assert(on.tex.needsTileAnimFrame(on.cam, 768, 416, 100));
assert(!off.tex.needsTileAnimFrame(off.cam, 768, 416, 100));

let atlas = null;
if (process.argv[2]) {
  atlas = await loadImage(readFileSync(process.argv[2]));
  assert.deepEqual([atlas.width, atlas.height], [1000, 120]);
  const ctx = createCanvas(atlas.width, atlas.height).getContext('2d');
  ctx.drawImage(atlas, 0, 0);
  const ids = new Set([31, 43, ...TORCH_DUST_IDS]);
  for (const id of ids) for (let v = 0; v < 3; v++) {
    const px = ctx.getImageData(...dustFrame(id, v)).data;
    assert(px.some((a, i) => i % 4 === 3 && a > 0), '真实图集空帧 ' + id + '/' + v);
  }
  console.log('Dust atlas OK: 1000×120, ' + ids.size * 3 + ' nonempty source rectangles.');
}
const stamps = createTileDustStamps(atlas);
const g = createCanvas(1440, 900).getContext('2d');
const dense = Array.from({ length: DUST_LIMIT }, (_, i) => tileDustEmitter([4, 215, 12][i % 3], 0, 0, 6 + i * 3, 20 + i));
let n = 0, max = 0, sum = 0, count = 0, source;
const render = (id, variant, style, x, y, size, opacity) => {
  g.globalAlpha = opacity;
  g.drawImage(stamps(id, variant, style), source.x * 10 + x, source.y * 10 + y, size, size);
  n++;
};
for (let tick = 0; tick < 600; tick++) {
  n = 0;
  const start = performance.now();
  for (source of dense) sampleTileDust(source, tick, render);
  if (tick >= 100) { sum += performance.now() - start; max = Math.max(max, n); count++; }
}
assert(max > 0 && max <= DUST_LIMIT * 2);
console.log('tile-dust OK: 4/12/215, seed, darkness, off, clip; ' + DUST_LIMIT + ' emitters, max ' + max + ' draws, ' + (sum / count).toFixed(3) + ' ms/frame (sampling + drawImage submission).');
