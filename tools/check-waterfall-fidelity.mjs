// 用法：node tools/check-waterfall-fidelity.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { F_ACTIVE, F_HALF, F_LIQUID_SHIFT } from '../client/src/world/wld.js';
import { createLiveWorld } from '../client/src/world/live.js';
import { createTexRenderer } from '../client/src/world/tex.js';
import { configureWaterfalls, createWaterfallPlanner, drawWaterfalls, traceWaterfall,
  waterfallAlpha, waterfallPremultiplied } from '../client/src/world/waterfall.js';
import { createTileDustStamps, sampleWaterfallDust, waterfallDustEvents, WATERFALL_DUST_LIMIT } from '../client/src/world/tile-anim.js';

const { createCanvas, Image, loadImage } = createRequire(new URL('../node-render/package.json', import.meta.url))('@napi-rs/canvas');
globalThis.document = { createElement: () => createCanvas(1, 1) };
globalThis.Image = class extends Image {
  set src(url) {
    try { super.src = readFileSync(new URL(url)); }
    catch (error) { queueMicrotask(() => this.onerror?.(error)); }
  }
};
const images = {};
for (const style of [0, 1, 14, 25]) {
  images[style] = await loadImage(readFileSync(new URL('../client/assets/waterfall/' + style + '.png', import.meta.url)));
}
configureWaterfalls({ images });

function fixture({ w = 32, h = 32 } = {}) {
  const world = createLiveWorld({ w, h, surface: 20, rock: 25 });
  const tile = (x, y, type, flags, liquid = 0) => {
    const i = x * h + y;
    world.tiles.type[i] = type;
    world.tiles.flags[i] = flags;
    world.tiles.liquid[i] = liquid;
  };
  return { world, tile };
}

const rect = p => [p.sx, p.sy, p.w, p.h];
function alphaAt(piece, img, frame = 0) {
  const c = createCanvas(piece.w, piece.h), g = c.getContext('2d');
  g.drawImage(img, frame * 32 + piece.sx, piece.sy, piece.w, piece.h, 0, 0, piece.w, piece.h);
  return Array.from(g.getImageData(0, 0, piece.w, piece.h).data).filter((_, i) => i % 4 === 3);
}
for (const direction of [-1, 1]) {
  for (const [kind, style] of [[1, 0], [2, 1], [3, 14]]) {
    const { world, tile } = fixture();
    tile(12, 6, 1, F_ACTIVE | F_HALF);
    tile(12 - direction, 6, 0, kind << F_LIQUID_SHIFT, 255);
    tile(12 + direction, 14, 1, F_ACTIVE);
    tile(12 + 2 * direction, 14, 1, F_ACTIVE);
    const pieces = traceWaterfall(world, { x: 12, y: 6, style }).cmds;
    const mouth = pieces.find(p => p.role === 'mouth'), landing = pieces.find(p => p.role === 'landing');
    assert.deepEqual([mouth.x, mouth.y, mouth.flip, ...rect(mouth)], [12 + direction, 6, direction === 1, 0, 0, 16, 16]);
    assert.deepEqual([landing.x, landing.y, landing.flip, ...rect(landing)], [12 + direction, 13, direction === 1, 0, 24, 32, 8]);
    assert.ok(pieces.some(p => p.role === 'run' && p.dy === landing.dy + 8));
    assert.ok(pieces.some(p => p.role === 'shaft' && p.y > landing.y && p.x !== mouth.x));
    for (let frame = 0; frame < 16; frame++) {
      for (const p of [mouth, landing]) {
        const alpha = alphaAt(p, images[style], frame);
        assert.ok(alpha.some(a => a > 0) && alpha.includes(0), '原版拼片应含透明轮廓 ' + style + '/' + frame + '/' + p.role);
      }
    }
    tile(12 + direction, 10, 0, kind << F_LIQUID_SHIFT, 128);
    const tail = traceWaterfall(world, { x: 12, y: 6, style }).cmds.at(-1);
    assert.deepEqual([tail.y, ...rect(tail)], [10, 0, 24, 32, 8], '池面裁到水面高度');
  }
}

const light = [20, 100, 255];
const open = { wall: 0 };
const expected = new Map([[0, [[20, 100, 255, 255], [10, 50, 127, 127]]],
  [1, [[190, 190, 255, 255], [95, 95, 127, 127]]], [14, [[16, 80, 204, 204], [8, 40, 102, 102]]]]);
for (const [style, colors] of expected) {
  for (const [i, step] of [89, 95].entries()) {
    const alpha = waterfallAlpha(style, open, 8, 12, step, 100);
    assert.deepEqual(waterfallPremultiplied(style, light, 0, alpha), colors[i]);
  }
}
assert.deepEqual(waterfallPremultiplied(0, light, 0, waterfallAlpha(0, { wall: 1 }, 8, 12, 95, 100)), [6, 30, 76, 76]);
assert.deepEqual(waterfallPremultiplied(2, light, 0, 0.5), [127, 0, 0, 127]);
assert.deepEqual(waterfallPremultiplied(17, light, 0, 0.5), [127, 127, 127, 127]);

// 真正的 drawWaterfalls：坡尾换贴图，却应使用上一格的颜色和 alpha。
const opaqueAtlas = createCanvas(512, 84), atlasCtx = opaqueAtlas.getContext('2d');
atlasCtx.fillStyle = 'white'; atlasCtx.fillRect(0, 0, 512, 84);
configureWaterfalls({ images: { 0: opaqueAtlas } });
const cg = createCanvas(16, 16).getContext('2d');
cg.scale(16, 16);
drawWaterfalls(cg, {}, 0, 0, 1, 1, 0, {
  lightRGBAt: () => [0, 0, 0],
  pieces: [{ style: 0, dx: 0, dy: 0, sx: 0, sy: 0, w: 16, h: 16, alpha: 1, color: { x: 0, y: 0, style: 17, alpha: 0.5 } }],
});
assert.deepEqual([...cg.getImageData(8, 8, 1, 1).data], [255, 255, 255, 127]);
configureWaterfalls({ images });

const event = { tick: 123, roll: 5, bits: 0xf9993ac1, direction: -1 };
const sampled = (t, b) => {
  const o = [];
  sampleWaterfallDust(event, t, b, (...p) => o.push(p));
  return o;
};
assert.equal(sampled(123, 150).length, 0);
assert.equal(sampled(123, 151).length, 1);
assert.equal(sampled(123, 20).length, 0);
assert.equal(sampled(122, 255).length, 0);
assert.equal(sampled(155, 255).length, 0);
const p = sampled(123, 255)[0], q = sampled(150, 255)[0];
assert.deepEqual(p.slice(0, 6), q.slice(0, 6), '固定位置与尺寸，无初速');
assert.ok(p[0] === 43 && p[3] >= 11 && p[3] <= 16 && p[4] >= 10 && p[4] <= 13 && q[6] < p[6]);
const stamp = createTileDustStamps();
assert.notEqual(stamp(43, p[1], p[2]), stamp(43, p[1], -1), '瀑布白点不复用生命水晶的红色缓存');

const test = fixture({ w: 64, h: 120 });
for (let x = 2; x < 61; x += 3) {
  test.tile(x, 4, 1, F_ACTIVE | F_HALF);
  test.tile(x - 1, 4, 0, 1 << F_LIQUID_SHIFT, 255);
}
const cam = { x: 0, y: 53, z: 8 }, vw = 512, vh = 400;
const planner = createWaterfallPlanner(test.world);
const plan = planner.forView({ x0: 0, x1: 0, y0: 0, y1: 1 }, cam, vw, vh, false);
const dust = waterfallDustEvents(plan.pieces, 0, 3600);
assert.deepEqual(dust, waterfallDustEvents(plan.pieces, 0, 3600));
assert.equal(waterfallDustEvents(plan.pieces.map(p => ({ ...p, step: 50 })), 0, 480).length, 0);
assert.equal(waterfallDustEvents(plan.pieces.map(p => ({ ...p, rain: 11 })), 0, 480).length, 0);
assert.equal(dust.length, new Set(dust.map(d => d.x + ',' + d.y + ',' + d.tick)).size);
const busy = new Uint16Array(3600);
for (const d of dust) {
  // 给负对照留出视口边距，确保粒子实际可见。
  if (d.x < 2 || d.x > 61 || d.y < 54 || d.y > 101) continue;
  for (let i = d.tick; i < d.tick + 32 && i < busy.length; i++) busy[i]++;
}
const tick = busy.findIndex(count => count >= WATERFALL_DUST_LIMIT + 4);
assert.ok(tick >= 0, '压力场景未达到粒子上限');

async function render(search) {
  globalThis.location = { search };
  const renderer = createTexRenderer(test.world, { waterfall: true });
  renderer.setLightMode('C');
  const view = createCanvas(vw, vh), ctx = view.getContext('2d');
  ctx.setTransform(cam.z, 0, 0, cam.z, -cam.x * cam.z, -cam.y * cam.z);
  const now = (tick + 0.1) / 60 * 1000;
  const draw = () => renderer.drawWorld(ctx, cam, vw, vh, null, now);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('瀑布压力场景分块超时')), 12000);
    renderer.onBuilt(() => {
      if (renderer.coverage(cam, vw, vh).missing) return;
      clearTimeout(timer);
      renderer.onBuilt(null);
      resolve();
    });
    draw();
  });
  ctx.clearRect(cam.x, cam.y, vw / cam.z, vh / cam.z);
  return { ...draw(), png: view.toBuffer('image/png') };
}
const [on, off, frozen] = [await render(''), await render('?waterfalldust=0'), await render('?anim=0')];
assert.equal(on.waterfallDust, WATERFALL_DUST_LIMIT);
assert.equal(off.waterfallDust, 0);
assert.equal(frozen.waterfallDust, 0);
assert.equal(on.drawn, off.drawn, '关闭喷粒仍画原瀑布');
assert.notDeepEqual(on.png, off.png, '开关必须只改变生产绘制路径上的粒子');
console.log('waterfall-fidelity OK: 6 套镜像嘴部/落地/裁剪、末段 RGB+alpha、坡尾色、喷粒确定性与开关，tick=' + tick + ' 上限 ' + on.waterfallDust + '/' + off.waterfallDust + '/' + frozen.waterfallDust);

