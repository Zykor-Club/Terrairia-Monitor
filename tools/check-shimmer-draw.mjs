// 用法：node tools/check-shimmer-draw.mjs [West.wld] [对照 tex.js 的文件 URL] [输出 PNG 前缀]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createLiveWorld } from '../client/src/world/live.js';
import { computeLiquid } from '../client/src/world/liquid.js';
import { createTexRenderer } from '../client/src/world/tex.js';
import { shimmerBaseColor, shimmerFrame, shimmerGlitterColor } from '../client/src/world/shimmer.js';
import { F_SHIMMER, F_LIQUID_SHIFT, F_ACTIVE, parseWorld } from '../client/src/world/wld.js';

const require = createRequire(new URL('../node-render/package.json', import.meta.url));
const { createCanvas, Image, Path2D } = require('@napi-rs/canvas');
globalThis.Path2D = Path2D;
let watch;
globalThis.document = { createElement: () => {
  const canvas = createCanvas(1, 1), get = canvas.getContext.bind(canvas);
  canvas.getContext = (...args) => {
    const ctx = get(...args);
    if (!ctx.watched) {
      const put = ctx.putImageData.bind(ctx);
      ctx.putImageData = (img, ...p) => {
        if (watch && img.width <= 129 && img.height <= 129) {
          watch.grids.push({ width: img.width, height: img.height, data: Buffer.from(img.data) });
        }
        put(img, ...p);
      };
      ctx.watched = true;
    }
    return ctx;
  };
  return canvas;
} };
globalThis.Image = class extends Image {
  set src(url) { super.src = readFileSync(new URL(url)); }
};
const ms = t => (t + 0.01) * 1000 / 60;
const [saved, oldModule, imagePrefix] = process.argv.slice(2);
const oldRenderer = oldModule && (await import(oldModule)).createTexRenderer;

function make(world, cam, w, h, enabled, mode, old = false, freeze = false) {
  globalThis.location = new URL('http://127.0.0.1/?' + (enabled ? '' : 'shimmer=0&') + (freeze ? 'anim=0' : ''));
  const tex = (old ? oldRenderer : createTexRenderer)(world);
  tex.setLightMode(mode);
  tex.setTime(12);
  const canvas = createCanvas(w, h), ctx = canvas.getContext('2d');
  function draw(now) {
    ctx.resetTransform();
    ctx.fillStyle = '#182028';
    ctx.fillRect(0, 0, w, h);
    ctx.setTransform(cam.z, 0, 0, cam.z, -cam.x * cam.z, -cam.y * cam.z);
    ctx.imageSmoothingEnabled = false;
    tex.drawWorld(ctx, cam, w, h, null, now);
  }
  async function warm() {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('构建超时 ' + JSON.stringify({ cam, stats: tex.stats() }))), 12000);
      tex.onBuilt(() => {
        if (tex.coverage(cam, w, h).missing) return;
        clearTimeout(timer);
        tex.onBuilt(null);
        resolve();
      });
      draw(0);
    });
    assert.equal(tex.stats().failed, 0);
  }
  const pixels = (x = 0, y = 0, pw = w, ph = h) => Buffer.from(ctx.getImageData(x, y, pw, ph).data);
  return { tex, ctx, canvas, draw, warm, pixels };
}

function trace(r, time, baseOnly = false) {
  const seen = { base: 0, sparkleDraws: 0, grids: [] };
  const drawImage = r.ctx.drawImage;
  r.ctx.drawImage = function (img, ...args) {
    if (this.globalCompositeOperation === 'lighter') {
      seen.sparkleDraws++;
      if (baseOnly) return;
    } else if (args.length === 8 && img.width < 1024 && img.height < 1024) {
      seen.base++;
    }
    drawImage.call(this, img, ...args);
  };
  watch = seen;
  try { r.draw(time); }
  finally { watch = null; r.ctx.drawImage = drawImage; }
  return seen;
}

function makePool(x0, y0, width, height) {
  const world = createLiveWorld({ w: 128, h: 64, surface: 8, rock: 28 });
  for (let x = x0; x < x0 + width; x++) {
    for (let y = y0; y < y0 + height; y++) {
      const i = x * world.h + y;
      world.tiles.liquid[i] = y === y0 ? 150 : 255;
      world.tiles.flags[i] = F_SHIMMER | (1 << F_LIQUID_SHIFT);
    }
    const p = x * world.h + y0 + height;
    world.tiles.type[p] = 1;
    world.tiles.flags[p] = F_ACTIVE;
  }
  return world;
}

const world = makePool(5, 6, 8, 6);
const cam = { x: 0, y: 0, z: 16 }, w = 320, h = 256;
const on = make(world, cam, w, h, true, 'C'), off = make(world, cam, w, h, false, 'C');
await on.warm();
await off.warm();
const cells = computeLiquid(world, -12, -12, 88, 88).filter(L => L.type === 3);
const x0 = Math.min(...cells.map(L => L.x)), y0 = Math.min(...cells.map(L => L.y));
const x1 = Math.max(...cells.map(L => L.x)) + 1, y1 = Math.max(...cells.map(L => L.y)) + 1;
const isEdge = L => L.sx !== 16 || L.sy % 80 !== 48;
const expected = cells.filter(L => isEdge(L) || (L.x + L.y) % 2 === 0);
assert.ok(expected.some(L => (L.x + L.y) & 1), 'fixture 需要奇数边帧');
assert.ok(cells.some(L => !isEdge(L) && ((L.x + L.y) & 1)), 'fixture 需要奇数本体');
for (const tick of [1, 360]) {
  const draw = trace(on, ms(tick));
  assert.equal(draw.base, 1);
  assert.equal(draw.sparkleDraws, 1);
  const [base] = draw.grids;
  assert.deepEqual([base.width, base.height], [x1 - x0 + 1, y1 - y0 + 1], '四角用多一行、多一列的网格');
  for (const [x, y] of [[0, 0], [base.width - 1, 0], [0, base.height - 1], [base.width - 1, base.height - 1]]) {
    const offset = (y * base.width + x) * 4;
    const data = base.data.subarray(offset, offset + 4);
    const color = shimmerBaseColor(x0 + x, y0 + y, tick);
    for (let c = 0; c < 3; c++) assert.ok(Math.abs(data[c] - color[c]) <= 1, '底色格角 RGB ±1');
  }
}
function columnJump(r, from, to, y, height) {
  const row = (right, x) => {
    const d = r.pixels(x - 1 + Number(right), y, 1, height), sum = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += d[i + c] / height;
    return sum;
  };
  let largest = 0;
  for (let x = from; x <= to; x += 16) {
    const a = row(false, x), b = row(true, x);
    largest = Math.max(largest, ...a.map((v, c) => Math.abs(v - b[c])));
  }
  return largest;
}
trace(on, ms(0), true);
const start = on.pixels(), baseJump = columnJump(on, 6 * 16, 12 * 16, 8 * 16, 3 * 16);
assert.ok(baseJump <= 3, '8×6 微光格边界 ' + baseJump);
trace(on, ms(90), true);
assert.notDeepEqual(on.pixels(), start);
trace(on, ms(360), true);
assert.deepEqual(on.pixels(), start, '仅底色的周期为 360 tick');
trace(on, ms(0));
const fullJump = columnJump(on, 6 * 16, 12 * 16, 8 * 16, 4 * 16);
assert.ok(fullJump <= 3, '全色格界列平均 ' + fullJump);

// 实际图集与独立的双线性参考，对拍闪点的形状、帧、格角颜色和混合权重。
const image = new Image();
await new Promise((resolve, reject) => {
  image.onload = resolve;
  image.onerror = reject;
  image.src = readFileSync(new URL('../client/assets/water/14.png', import.meta.url));
});
const sprite = createCanvas(image.width, image.height).getContext('2d');
sprite.drawImage(image, 0, 0);
const atlas = sprite.getImageData(0, 0, image.width, image.height).data;
let even = 0, oddEdge = 0, oddBody = 0;
const sampleFrame = [];
for (const tick of [0, 360]) {
  trace(on, ms(tick), true);
  const shade = on.pixels();
  trace(on, ms(tick));
  const full = on.pixels();
  for (const L of cells) {
    const edge = isEdge(L);
    const parity = (L.x + L.y) & 1;
    const enabled = edge || !parity;
    const sy = L.sy + 80 * shimmerFrame(edge, L.x, L.y, tick);
    const vertices = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) =>
      shimmerGlitterColor(edge, L.x + dx, L.y + dy, tick));
    let lit = false;
    for (let py = 0; py < L.sh; py++) for (let px = 0; px < L.sw; px++) {
      const X = L.x * 16 + L.ox + px, Y = L.y * 16 + L.oy + py;
      const dst = (Y * w + X) * 4;
      const src = ((sy + py) * image.width + L.sx + 48 + px) * 4;
      const u = (L.ox + px + 0.5) / 16, v = (L.oy + py + 0.5) / 16;
      const weights = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v];
      const strength = enabled ? atlas[src] * atlas[src + 3] * L.opacity / (255 * 255) : 0;
      for (let c = 0; c < 3; c++) {
        const contribution = strength * vertices.reduce((sum, color, i) =>
          sum + color[c] * Math.max(0, Math.min(1, color[3])) * weights[i], 0);
        if (contribution >= 3) lit = true;
        assert.ok(Math.abs(full[dst + c] - Math.min(255, shade[dst + c] + contribution)) <= 2,
          '闪点像素与四角色不一致 ' + JSON.stringify({ tick, X, Y, edge, parity, sy, c, actual: full[dst+c], contribution }));
      }
    }
    if (lit && parity && edge) oddEdge++;
    if (lit && !parity && !edge) even++;
    if (!lit && parity && !edge) oddBody++;
  }
  sampleFrame.push(full);
}
assert.ok(oddEdge > 0 && oddBody > 0 && even > 0);
assert.notDeepEqual(...sampleFrame, '闪点帧随 360 tick 改变，底色已回到同一相位');
const seamCam = { x: 59, y: 4, z: 16 };
const seam = make(makePool(61, 6, 8, 6), seamCam, w, h, true, 'C');
await seam.warm();
assert.equal(trace(seam, ms(0), true).base, 1);
const seamJump = columnJump(seam, (64 - seamCam.x) * 16, (64 - seamCam.x) * 16, 4 * 16, 3 * 16);
assert.ok(seamJump <= 3, '跨分块格边界 ' + seamJump);

assert.equal(on.tex.needsTileAnimFrame(cam, w, h, ms(0)), true);
assert.equal(on.tex.needsTileAnimFrame(cam, w, h, ms(0) + 1), false);
assert.equal(on.tex.needsTileAnimFrame(cam, w, h, ms(1)), true);
assert.equal(on.tex.needsTileAnimFrame({ x: 40, y: 40, z: 16 }, w, h, ms(2)), false);
const frozen = make(world, cam, w, h, true, 'C', false, true);
await frozen.warm();
frozen.draw(ms(0));
const frozenFrame = frozen.pixels();
assert.equal(frozen.tex.needsTileAnimFrame(cam, w, h, ms(90)), false);
frozen.draw(ms(90));
assert.deepEqual(frozen.pixels(), frozenFrame, '?anim=0 冻结两层');
assert.equal(trace(off, ms(90)).grids.length, 0);
const flat = off.pixels();
off.draw(ms(360));
assert.deepEqual(off.pixels(), flat);
const old = await off.tex.debugLiquidMasks(0, 0);
off.ctx.resetTransform();
off.ctx.fillStyle = '#182028';
off.ctx.fillRect(0, 0, w, h);
off.ctx.drawImage(old.composite, 0, 0, 1024, 1024, 0, 0, 1025, 1025);
assert.deepEqual(off.pixels(), flat, '?shimmer=0 与旧静态分块像素一致');
if (oldRenderer) {
  const ref = make(world, cam, w, h, false, 'C', true);
  await ref.warm();
  ref.draw(ms(90));
  assert.deepEqual(ref.pixels(), flat, '应用补丁前后关闭开关的像素一致');
}
console.log('check-shimmer-draw OK: 8×6 格、四角 ±1、T=0/90/360、边帧与本体、源框、opacity、关闭逐像素、冻结。');
console.log('格界列平均最大 ΔRGB（底色/含闪点/跨块）='
  + [baseJump, fullJump, seamJump].map(x => x.toFixed(2)).join('/'));

function timing(active, disabled) {
  function run(r) {
    const before = performance.now();
    for (let f = 0; f < 48; f++) r.draw(ms(f * 3));
    r.ctx.getImageData(0, 0, 1, 1);
    return (performance.now() - before) / 48;
  }
  const paired = Array.from({ length: 7 }, (_, k) => {
    if (k & 1) { const off = run(disabled); return { on: run(active), off }; }
    const on = run(active); return { on, off: run(disabled) };
  });
  const median = xs => xs.sort((a, b) => a - b)[3];
  return [median(paired.map(p => p.on)), median(paired.map(p => p.off)), median(paired.map(p => p.on - p.off))];
}

if (saved) {
  const real = parseWorld(readFileSync(saved)), width = 1440, height = 900;
  const view = { x: 1245 - width / 32, y: 1195 - height / 32, z: 16 };
  const active = make(real, view, width, height, true, 'B');
  const disabled = make(real, view, width, height, false, 'B', Boolean(oldRenderer));
  await active.warm();
  await disabled.warm();
  const draws = trace(active, ms(0)), a = active.pixels();
  assert.ok(draws.sparkleDraws > 0, saved + ' (1245,1195) 无 sparkle');
  if (imagePrefix) {
    writeFileSync(imagePrefix + '-on.png', active.canvas.toBuffer('image/png'));
    if (oldRenderer) {
      const previous = make(real, view, width, height, true, 'B', true);
      await previous.warm();
      previous.draw(ms(0));
      writeFileSync(imagePrefix + '-previous.png', previous.canvas.toBuffer('image/png'));
      const [nextMs, previousMs, diff] = timing(active, previous);
      console.log('四角/逐格色桶同场配对 ' + nextMs.toFixed(3) + '/' + previousMs.toFixed(3)
        + ' ms/帧，差值 ' + diff.toFixed(3) + ' ms/帧');
    }
  }
  active.draw(ms(90));
  assert.notDeepEqual(active.pixels(), a);
  disabled.draw(ms(90));
  if (imagePrefix) writeFileSync(imagePrefix + '-off.png', disabled.canvas.toBuffer('image/png'));
  function report(active, disabled, draws, w, h) {
    const built = active.tex.stats().built;
    const [on, off, extra] = timing(active, disabled);
    assert.equal(active.tex.stats().built, built);
    console.log('West.wld (1245,1195) ' + w + '×' + h + ' z=16 B：主画布底色/闪点 ' + draws.base + '/' + draws.sparkleDraws
      + ' 次；on/off ' + on.toFixed(3) + '/' + off.toFixed(3)
      + ' ms/帧，配对增量 ' + extra.toFixed(3) + ' ms/帧，0 重建');
  }
  report(active, disabled, draws, width, height);
  const cropWidth = 288, cropHeight = 160;
  const cropView = { x: 1245 - cropWidth / 32, y: 1195 - cropHeight / 32, z: 16 };
  const smallOn = make(real, cropView, cropWidth, cropHeight, true, 'B');
  const smallOff = make(real, cropView, cropWidth, cropHeight, false, 'B');
  await smallOn.warm();
  await smallOff.warm();
  report(smallOn, smallOff, trace(smallOn, ms(0)), cropWidth, cropHeight);
}
