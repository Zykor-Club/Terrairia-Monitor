// 用法：node MapViewer/tools/check-tile-anim.mjs [West.wld PixelArt_Large.wld]
// 真实贴图、生产渲染函数与 Node Canvas。吞吐测试包括 1440×900 的合成和提交。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createLiveWorld } from '../client/src/world/live.js';
import { createTexRenderer } from '../client/src/world/tex.js';
import { F_ACTIVE, parseWorld } from '../client/src/world/wld.js';
import { TILE_ANIMATION_CLOCKS, frameOffset, hasTileAnimation, tileAnimationFrame, tileAnimationSource, tileAnimationTick } from '../client/src/world/tile-anim.js';

const require = createRequire(new URL('../node-render/package.json', import.meta.url));
const { createCanvas, Image } = require('@napi-rs/canvas');
globalThis.document = { createElement: () => createCanvas(1, 1) };
globalThis.Image = class extends Image {
  set src(url) { super.src = readFileSync(new URL(url)); }
};

function place(world, type, x0, y0, rows, baseX = 0, baseY = 0, cols = 3) {
  const { type: ids, flags, frames } = world.tiles;
  for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) {
    const i = (x0 + x) * world.h + y0 + y;
    ids[i] = type;
    flags[i] = F_ACTIVE;
    frames.stored[i] = 1;
    frames.x[i] = baseX + x * 18;
    frames.y[i] = baseY + y * 18;
  }
}

const fixture = createLiveWorld({ w: 64, h: 64, surface: 13, rock: 30 });
const objects = [[215, 8, 6, 2], [405, 8, 14, 2], [219, 8, 22, 3], [12, 8, 29, 2, 2]];
for (const [type, x, y, rows, cols = 3] of objects) {
  place(fixture, type, x, y, rows, 0, 0, cols);
  place(fixture, type, x + 14, y, rows, 0, 0, cols);
}
place(fixture, 215, 35, 6, 2, 0, 36);
place(fixture, 405, 35, 14, 2, 54);
place(fixture, 125, 35, 22, 2, 0, 0, 2);

function view(w, h) {
  return createCanvas(w, h).getContext('2d');
}
function draw(tex, g, cam, w, h, now) {
  g.resetTransform();
  g.fillStyle = '#111317';
  g.fillRect(0, 0, g.canvas.width, g.canvas.height);
  g.setTransform(cam.z, 0, 0, cam.z, -cam.x * cam.z, -cam.y * cam.z);
  g.imageSmoothingEnabled = false;
  tex.drawWorld(g, cam, w, h, null, now);
}
async function warm(tex, g, cam, w, h) {
  if (tex.coverage(cam, w, h).need && !tex.coverage(cam, w, h).missing) return;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('分块构建超时')), 12000);
    tex.onBuilt(() => {
      if (tex.coverage(cam, w, h).missing) return;
      clearTimeout(timer);
      tex.onBuilt(null);
      resolve();
    });
    draw(tex, g, cam, w, h, 0);
  });
}

const w = 720, h = 480, cam = { x: 4, y: 4, z: 16 };
const on = createTexRenderer(fixture, { tileAnimation: true });
const off = createTexRenderer(fixture);
on.setLightMode('C');
off.setLightMode('C');
const frameCalls = new WeakMap();
function recordFrames(g) {
  const calls = [];
  const original = g.drawImage;
  g.drawImage = function (...args) {
    const [image, sx, , sw, , x, y] = args;
    if (args.length === 9 && sw === 16 && (image.width === 128 || image.width === 160) && image.height <= 18) {
      calls.push({ x: Math.round(x), y: Math.floor(y), phase: sx / 16 });
    }
    return original.apply(this, args);
  };
  frameCalls.set(g, calls);
  return calls;
}
function capture(tex, now, width = w) {
  const g = view(w, h);
  recordFrames(g);
  draw(tex, g, cam, width, h, now);
  return g;
}
await warm(on, view(w, h), cam, w, h);
await warm(off, view(w, h), cam, w, h);
const start = capture(on, 0), next = capture(on, 100);
const freeze = capture(off, 0), freezeLater = capture(off, 100);
const region = (g, x, y, rows) => g.getImageData((x - cam.x) * 16, (y - cam.y) * 16, 48, rows * 16 + 3).data;
const phases = (g, x, y, rows) => frameCalls.get(g).filter(t => t.x >= x && t.x < x + 3 && t.y >= y && t.y < y + rows).map(t => t.phase);
for (const [type, x, y, rows, cols = 3] of objects) {
  assert.notDeepEqual(region(start, x, y, rows), region(next, x, y, rows), type + ' 不同时间应换帧');
  // 对比实际 drawImage 的源槽，屏幕上的像素舍入依锚点位置而异。
  for (const [g, expected] of [[start, 0], [next, 1]]) {
    assert.deepEqual(phases(g, x, y, rows), Array(cols * rows).fill(expected), type + ' 选错源帧');
    assert.deepEqual(phases(g, x, y, rows), phases(g, x + 14, y, rows), type + ' 两个坐标应同相');
  }
  assert.deepEqual(region(freeze, x, y, rows), region(freezeLater, x, y, rows), type + ' 开关关闭后应静止');
  assert.equal(phases(freeze, x, y, rows).length, 0, type + ' 关闭后不应走动画覆盖层');
}
const crystalSheet = readFileSync(new URL('../client/assets/tiles/12.png', import.meta.url));
assert.deepEqual([crystalSheet.readUInt32BE(16), crystalSheet.readUInt32BE(20)], [36, 396]);
for (const type of [12, 665]) for (const fx of [0, 18]) for (const fy of [0, 18]) {
  const spec = tileAnimationSource(type, fx, fy);
  assert.deepEqual([spec.sx, spec.sy, spec.count, spec.top, spec.height], [fx, fy, 10, 0, 16]);
  for (let frame = 0; frame < 10; frame++) {
    assert.equal(tileAnimationFrame(type, frame * 6), frame);
    assert.deepEqual([...spec.frames.slice(2 * frame, 2 * frame + 2), 16, spec.height], [fx, fy + 36 * frame, 16, 16]);
  }
  assert.equal(tileAnimationFrame(type, 60), 0);
}
assert(!hasTileAnimation(125), '水晶球 125 原版没有 AnimateTiles 计数器');
assert.deepEqual(tileAnimationSource(215, 0, 36).frames, [0, 288]);
assert.equal(tileAnimationSource(405, 54, 18).count, 1);
assert.equal(tileAnimationSource(405, 0, 18).height, 18);
assert.deepEqual(TILE_ANIMATION_CLOCKS[665], { step: 6, count: 10, alias: 12 });
assert.deepEqual(TILE_ANIMATION_CLOCKS[696], { step: 8, count: 4, alias: 31 });
assert(!hasTileAnimation(519), '香蒲的坐标翻转/风摆属于水草层，没有整格时钟');
assert.deepEqual(tileAnimationSource(17, 0, 36).frames.slice(0, 4), [0, 36, 0, 74]);
assert.deepEqual(tileAnimationSource(614, 18, 36).frames.slice(0, 6), [18, 36, 72, 36, 126, 36]);
const phase272 = frameOffset(272, 1, 3);
assert.equal(tileAnimationFrame(272, phase272), 1);
assert.deepEqual(tileAnimationSource(272, 18, 36, 1, 3).frames, [18, 36, 18, 126]);
assert.equal(frameOffset(207, 101, 0, 18), frameOffset(207, 100, 0, 0));
assert.equal(frameOffset(507, 10, 7), 299);
assert.equal(tileAnimationFrame(422, 4), 3);
assert.equal(tileAnimationFrame(593, 45), 5);
assert.equal(tileAnimationSource(244, 54, 0).count, 1);
assert.equal(tileAnimationSource(410, 0, 36).count, 1);
assert.deepEqual(tileAnimationSource(129, 414, 0).frames.slice(0, 6), [414, 0, 324, 0, 342, 0]);
for (const y of [6, 14, 22]) assert.deepEqual(region(start, 35, y, 2), region(next, 35, y, 2), '熄灭物件和水晶球保持静态');
assert.equal(tileAnimationFrame(215, tileAnimationTick(70)), 1);
assert.equal(tileAnimationFrame(405, tileAnimationTick(70)), 0);
assert.equal(tileAnimationFrame(219, 50), 0);
assert(on.needsTileAnimFrame(cam, w, h, 70));
assert(!on.needsTileAnimFrame(cam, w, h, 71));
assert(on.needsTileAnimFrame(cam, w, h, 90));
assert(!off.needsTileAnimFrame(cam, w, h, 90));
for (const [, , y, rows] of objects) {
  const edge = 88, yy = (y - cam.y) * 16, hh = rows * 16 + 3;
  const clip1 = capture(on, 0, edge), clip2 = capture(on, 100, edge);
  assert.deepEqual(clip1.getImageData(edge, yy, w - edge, hh).data, clip2.getImageData(edge, yy, w - edge, hh).data,
    '动画像素不得渗出视口');
  assert.notDeepEqual(clip1.getImageData(64, yy, edge - 64, hh).data, clip2.getImageData(64, yy, edge - 64, hh).data,
    '裁剪边界必须穿过实际变化的动画精灵');
}
console.log('check-tile-anim OK: 12/215/405/219 两帧变化、关闭静止、全局同步、熄灭和视口裁剪；125 静态。');

const perf = createLiveWorld({ w: 384, h: 256, surface: 60, rock: 100 });
for (let x = 156; x < 239; x += 8) for (let y = 97; y < 151; y += 7) {
  const types = [215, 405, 219];
  const type = types[(x + y) % 3];
  place(perf, type, x, y, type === 219 ? 3 : 2);
}
const cases = [
  { name: 'off', tex: createTexRenderer(perf), screen: view(1440, 900) },
  { name: 'on', tex: createTexRenderer(perf, { tileAnimation: true }), screen: view(1440, 900) },
];
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const timing = [];
for (const z of [4.8, 8, 16]) {
  const cam = { x: 192 - 720 / z, y: 128 - 450 / z, z };
  const render = ({ tex, screen }, f) => {
    draw(tex, screen, cam, 1440, 900, f * 17);
    screen.getImageData(0, 0, 1, 1);
  };
  for (const test of cases) {
    await warm(test.tex, test.screen, cam, 1440, 900);
    test.built = test.tex.stats().built;
    test.samples = [];
    for (let f = 0; f < 8; f++) render(test, f);
  }
  // 交替测同场景，避开固定开/关顺序导致的调度和冷启动偏差。
  const count = 12;
  for (let b = 0; b < 5; b++) {
    for (const test of b % 2 ? [...cases].reverse() : cases) {
      const t = performance.now();
      for (let f = 0; f < count; f++) render(test, b * count + f);
      test.samples.push((performance.now() - t) / count);
    }
  }
  const [offMs, onMs] = cases.map(test => median(test.samples));
  for (const { tex, built, name } of cases) {
    assert.equal(tex.stats().failed, 0, name + ' 模式不应有分块构建失败');
    assert.equal(tex.stats().built, built, name + ' 模式推进动画帧不应重新建块');
  }
  // 88 件家具的压力场要软件光栅化数百个精灵并强制回读。
  // 配对测试观察到最多约 50ms 增量，给 60ms 余量。慢宿主关态超过 120ms 时按 1.5×。
  const limit = Math.max(offMs + 60, offMs * 1.5);
  timing.push({ z, offMs, onMs, ratio: onMs / offMs, limit });
}
console.table(timing.map(row => Object.fromEntries(Object.entries(row).map(([key, v]) => [key, +v.toFixed(2)]))));
for (const { z, offMs, onMs, limit } of timing) {
  assert(onMs <= limit, `z=${z} 的 Node 合成超过配对预算（关闭 ${offMs.toFixed(2)}ms，开启 ${onMs.toFixed(2)}ms，预算 ${limit.toFixed(2)}ms）`);
}

if (process.argv.length > 2) {
  const files = process.argv.slice(2);
  assert.equal(files.length, 2, '须传入 SourceMap 的 West.wld 和 PixelArt_Large.wld');
  function countWest(file) {
    const world = parseWorld(readFileSync(file));
    assert.equal(world.name, 'SourceMap');
    const counts = { campfire: 0, lit: 0, fireplace: 0, extractinator: 0 };
    for (let i = 0; i < world.tiles.type.length; i++) {
      if (!(world.tiles.flags[i] & F_ACTIVE)) continue;
      switch (world.tiles.type[i]) {
        case 215: counts.campfire++; if (world.frames.y[i] < 36) counts.lit++; break;
        case 405: counts.fireplace++; break;
        case 219: counts.extractinator++; break;
      }
    }
    assert.deepEqual(counts, { campfire: 78, lit: 0, fireplace: 0, extractinator: 0 });
    console.log('SourceMap: 78 个篝火格全部熄灭，0 个壁炉/萃取机格。');
  }
  countWest(files[0]);
  const crystalWorld = parseWorld(readFileSync(files[0]));
  const crystalTex = createTexRenderer(crystalWorld, { tileAnimation: true });
  crystalTex.setLightMode('B');
  const scene = { x: 64, y: 801, z: 16 };
  for (let dx = 0; dx < 2; dx++) for (let dy = 0; dy < 2; dy++) {
    const i = (73 + dx) * crystalWorld.h + 809 + dy;
    assert.equal(crystalWorld.tiles.type[i], 12, 'SourceMap (73,809) 水晶源格');
    assert.deepEqual([crystalWorld.frames.x[i], crystalWorld.frames.y[i]], [18 * dx, 18 * dy]);
  }
  await warm(crystalTex, view(320, 256), scene, 320, 256);
  assert.equal(crystalTex.stats().failed, 0);
  const samples = [];
  for (const [time, phase] of [[0, 0], [101, 1], [901, 9], [1001, 0]]) {
    const g = view(320, 256);
    const calls = recordFrames(g);
    draw(crystalTex, g, scene, 320, 256, time);
    assert.deepEqual(calls.filter(t => 73 <= t.x && t.x <= 74 && 809 <= t.y && t.y <= 810).map(t => t.phase),
      [phase, phase, phase, phase], 'SourceMap (73,809) 真地图水晶源槽');
    samples.push(g.getImageData((73 - scene.x) * 16, (809 - scene.y) * 16, 33, 33).data);
  }
  assert.notDeepEqual(samples[0], samples[1], '真实水晶换帧要改变像素');
  assert.deepEqual(samples[0], samples[3], '真实水晶第十帧后循环');
  console.log('SourceMap (73,809): life crystal, 4 cells, source slots 0 → 1 → 9 → 0, failed=0.');
  const world = parseWorld(readFileSync(files[1]));
  assert.equal(world.name, 'PixelArt_Large');
  for (let dx = 0; dx < 3; dx++) for (let dy = 0; dy < 3; dy++) {
    const i = (3285 + dx) * world.h + 786 + dy;
    assert.equal(world.tiles.type[i], 219);
    assert(world.tiles.flags[i] & F_ACTIVE);
    assert.deepEqual([world.frames.x[i], world.frames.y[i]], [18 * dx, 18 * dy]);
  }

  const renderer = createTexRenderer(world, { tileAnimation: true });
  renderer.setLightMode('B');
  const w = 480, h = 320, cam = { x: 3286 - w / 32, y: 787 - h / 32, z: 16 };
  const baked = new Set();
  const create = document.createElement;
  const watched = new WeakSet();
  document.createElement = (...args) => {
    const canvas = create(...args);
    const originalContext = canvas.getContext.bind(canvas);
    canvas.getContext = (...args) => {
      const ctx = originalContext(...args);
      if (!watched.has(ctx)) {
        const originalDraw = ctx.drawImage;
        ctx.drawImage = function (...params) {
          const [img, sx, sy, sw, sh] = params;
          if (img.__key === 'tiles/219' && sw === 16 && sh === 16) baked.add(sx + '/' + sy);
          return originalDraw.apply(this, params);
        };
        watched.add(ctx);
      }
      return ctx;
    };
    return canvas;
  };
  try { await warm(renderer, view(w, h), cam, w, h); }
  finally { document.createElement = create; }
  assert.equal(renderer.stats().failed, 0);
  for (const sx of [0, 18, 36]) for (const fy of [0, 18, 36]) for (let f = 0; f < 10; f++) {
    assert(baked.has(sx + '/' + (fy + f * 54)), `漏烘萃取机源框 ${sx}, ${fy + f * 54}`);
  }

  const frames = [];
  for (const [now, phase] of [[0, 0], [100, 1], [800, 9], [850, 0]]) {
    const g = view(w, h), calls = recordFrames(g);
    draw(renderer, g, cam, w, h, now);
    const actual = calls.filter(t => t.x >= 3285 && t.x <= 3287 && t.y >= 786 && t.y <= 788).map(t => t.phase);
    assert.deepEqual(actual, Array(9).fill(phase), '真存档的九格萃取机应同相');
    frames.push(g.getImageData((3285 - cam.x) * 16, (786 - cam.y) * 16, 48, 50).data);
  }
  assert.notDeepEqual(frames[0], frames[1]);
  assert.deepEqual(frames[0], frames[3]);
  console.log('PixelArt_Large (3285,786): 90 个源框通过，9 格相位 0 → 1 → 9 → 0，failed=0。');
}
