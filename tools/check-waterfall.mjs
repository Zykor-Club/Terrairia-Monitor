// 用法：node tools/check-waterfall.mjs [West.wld] [PixelArt_Large.wld]
// 核对 WaterfallManager 的源规则、整条路径、原图源框、图层和时钟。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { applyLavaBurn, parseWorld, F_ACTIVE, F_HALF, F_LIQUID_SHIFT, F_SHIMMER } from '../client/src/world/wld.js';
import { createLiveWorld } from '../client/src/world/live.js';
import { createTexRenderer } from '../client/src/world/tex.js';
import { configureWaterfalls, createWaterfallPlanner, drawWaterfalls, findWaterfalls, traceWaterfall, waterfallFrame, waterfallAlpha, waterfallRGB } from '../client/src/world/waterfall.js';

const require = createRequire(new URL('../node-render/package.json', import.meta.url));
const { createCanvas, Image, loadImage } = require('@napi-rs/canvas');
globalThis.Image = class extends Image {
  set src(url) {
    try { super.src = readFileSync(new URL(url)); }
    catch (error) { queueMicrotask(() => this.onerror?.(error)); }
  }
};
globalThis.document = { createElement: () => createCanvas(1, 1) };

const assets = new URL('../client/assets/waterfall/', import.meta.url);
const images = {};
for (const n of [0, 1, 11, 12, 14, 25]) images[n] = await loadImage(readFileSync(new URL(n + '.png', assets)));
configureWaterfalls({ images });

const W = 24, H = 40;
function makeWorld() {
  const world = {
    w: W, h: H, worldSurface: 12,
    tiles: {
      flags: new Uint8Array(W * H), type: new Int16Array(W * H), liquid: new Uint8Array(W * H),
      slope: new Uint8Array(W * H), wall: new Uint8Array(W * H),
    },
  };
  const at = (x, y) => x * H + y;
  return {
    world,
    solid(x, y, type = 1) { const i = at(x, y); world.tiles.flags[i] = F_ACTIVE; world.tiles.type[i] = type; return this; },
    half(x, y, type = 19) { const i = at(x, y); world.tiles.flags[i] = F_ACTIVE | F_HALF; world.tiles.type[i] = type; return this; },
    liquid(x, y, kind, amount = 255) {
      const i = at(x, y);
      world.tiles.liquid[i] = amount;
      if (kind === 25) world.tiles.flags[i] |= F_SHIMMER;
      else if (kind) world.tiles.flags[i] |= kind << F_LIQUID_SHIFT;
      return this;
    },
    slope(x, y, s) { world.tiles.slope[at(x, y)] = s; return this; },
  };
}

// —— 1. 源判定：半砖 + 上方空 + 左满液 + 右空 ——
{
  const w = makeWorld();
  w.half(10, 10).liquid(9, 10, 1).solid(20, 20);
  const found = findWaterfalls(w.world, 0, 0, W - 1, H - 1);
  assert.equal(found.length, 1, '应只找到 1 个源');
  assert.deepEqual(found[0], { x: 10, y: 10, style: 0 }, '水应映射到 style 0');
}
// 上方有液量 >= 16 不算源；左右都没液也不算；一侧有斜坡不算「空」
{
  const w = makeWorld();
  w.half(10, 10).liquid(9, 10, 1).liquid(10, 9, 1, 40);
  assert.equal(findWaterfalls(w.world, 0, 0, W - 1, H - 1).length, 0, '上方液量 >=16 不能成源');
}
{
  const w = makeWorld();
  w.half(10, 10);
  assert.equal(findWaterfalls(w.world, 0, 0, W - 1, H - 1).length, 0, '两侧无液不能成源');
}
{
  const w = makeWorld();
  w.half(10, 10).liquid(9, 10, 1).slope(11, 10, 1);
  assert.equal(findWaterfalls(w.world, 0, 0, W - 1, H - 1).length, 0, '对侧是斜坡不能算空');
}
// —— 2. 类型映射 ——
for (const [kind, style] of [[1, 0], [25, 25]]) {
  const w = makeWorld();
  w.half(10, 10).liquid(9, 10, kind);
  assert.equal(findWaterfalls(w.world, 0, 0, W - 1, H - 1)[0].style, style, '液体类型 -> style');
}
assert.equal((() => { const w = makeWorld(); w.half(10, 10).liquid(9, 10, 2); return findWaterfalls(w.world, 0, 0, W - 1, H - 1)[0].style; })(), 1, '岩浆 -> 1');
assert.equal((() => { const w = makeWorld(); w.half(10, 10).liquid(9, 10, 3); return findWaterfalls(w.world, 0, 0, W - 1, H - 1)[0].style; })(), 14, '蜂蜜 -> 14');

// —— 3. 帧循环 ——
assert.equal(waterfallFrame(0, 0), 0, 'tick 0 -> 帧 0');
assert.equal(waterfallFrame(1000 / 60 * 3, 0), 1, '水每 3 tick 一帧');
assert.equal(waterfallFrame(1000 / 60 * 3 * 16, 0), 0, '16 帧循环');
assert.equal(waterfallFrame(1000 / 60 * 3, 1), 0, '岩浆每 7 tick 一帧');
assert.equal(waterfallFrame(1000 / 60 * 7, 1), 1, '岩浆 7 tick 后进一帧');

// —— 4. 原版判色、柱体、裁切、转角与溅射 ——
const open = { wall: 0, echo: false }, walled = { wall: 1, echo: false };
assert.equal(waterfallAlpha(0, open, 9, 12, 0, 100), 1);
assert.equal(waterfallAlpha(0, walled, 9, 12, 0, 100), 0.6);
assert.equal(waterfallAlpha(0, open, 12, 12, 0, 100), 0.6);
assert.equal(waterfallAlpha(0, open, 12, 12, 95, 100), 0.3);
assert.equal(waterfallAlpha(1, open, 9, 12, 0, 100), 1);
assert.equal(waterfallAlpha(14, open, 9, 12, 0, 100), 0.8);
assert.equal(waterfallAlpha(25, open, 9, 12, 0, 100), 0.75);
assert.deepEqual(waterfallRGB(1, [20, 100, 255], 0), [190, 190, 255]);
assert.deepEqual(waterfallRGB(17, [0, 0, 0], 0), [255, 255, 255]);

const src = { x: 10, y: 10, style: 0 };
const openFall = makeWorld().half(10, 10).liquid(9, 10, 1).world;
const openPath = traceWaterfall(openFall, src);
const rect = p => [p.sx, p.sy, p.w, p.h];
assert.deepEqual(openPath.cmds.slice(0, 3).map(p => [p.role, p.x, p.y, ...rect(p)]),
  [['run',10,10,16,0,16,16],['mouth',11,10,0,0,16,16],['shaft',11,11,0,24,32,16]]);
assert.ok(openPath.drop >= 20);

const floor = makeWorld().half(10, 10).liquid(9, 10, 1).solid(11, 15).solid(12, 15).world;
const around = traceWaterfall(floor, src).cmds;
const landing = around.find(p => p.role === 'landing');
assert.deepEqual(rect(landing), [0, 24, 32, 8]);
assert.equal(landing.y, 14);
assert.ok(around.some(p => p.role === 'run' && p.y === 14 && p.dy % 16 === 8));
assert.ok(around.some(p => p.role === 'shaft' && p.x === 13 && p.y > landing.y), '跨过凸起后再次垂落');

const slope = makeWorld().half(10,10).liquid(9,10,1).solid(11,14).slope(11,14,1).world;
const strips = traceWaterfall(slope, src).cmds.filter(p => p.role === 'slope-strip');
assert.equal(strips.length, 8);
assert.deepEqual(rect(strips[0]), [30, 0, 2, 8]);
assert.ok(strips[0].dy < strips.at(-1).dy);
const damp = makeWorld().half(10,10).liquid(9,10,1).liquid(11,14,1,128).world;
const terminal = traceWaterfall(damp,src).cmds.at(-1);
assert.deepEqual([terminal.y, ...rect(terminal)], [14, 0, 24, 32, 8]);
const wetPlatform = makeWorld().half(10,10,54).liquid(9,10,1).world;
assert.deepEqual(rect(traceWaterfall(wetPlatform,src).cmds[0]), [16,0,16,8]);

function render(world, now = 0, opts = {}) {
  const cv = createCanvas(W * 16, H * 16), ctx = cv.getContext('2d');
  ctx.setTransform(16, 0, 0, 16, 0, 0);
  return { cv, ctx, n: drawWaterfalls(ctx, world, 0, 0, W, H, now, opts) };
}
function row(canvas, y, x = 10 * 16, w = 32) {
  const data = canvas.ctx.getImageData(x, y, w, 1).data;
  return [...data].filter((v, i) => i % 4 === 3);
}
const clear = render(openFall);
for (let y = 11 * 16; y < 14 * 16; y++) {
  assert.equal(row(clear, y).filter(a => a > 0).length, 10, '原版竖柱每一行都连续，' + y);
}
assert.equal(Math.max(...row(clear, 12 * 16 + 8)), 153);
assert.equal(render(openFall, 0, { enabled: false }).n, 0);
const dark = render(openFall, 0, { lightAt: () => 0.5 });
const lit = clear.ctx.getImageData(10 * 16, 12 * 16, 32, 16).data;
const dimmed = dark.ctx.getImageData(10 * 16, 12 * 16, 32, 16).data;
for (let i = 0; i < lit.length; i += 4) {
  assert.equal(lit[i+3], dimmed[i+3]);
  for (let c = 0; c < 3; c++) assert.ok(Math.abs(lit[i+c] - 2 * dimmed[i+c]) <= 11);
}
const shimmer = makeWorld().half(10,10).liquid(9,10,25).world;
const phase0 = render(shimmer,0).cv.getContext('2d').getImageData(160,192,32,16).data;
const phase1 = render(shimmer,1000).cv.getContext('2d').getImageData(160,192,32,16).data;
assert.notDeepEqual(phase0, phase1, '微光瀑布底色与闪点随时钟改变');

// 生产路径断言非实心块、瀑布、实心块的提交顺序。
const world = createLiveWorld({ w:64,h:64,surface:25,rock: 40 });
const at = (x,y)=>x*world.h+y;
world.tiles.flags[at(10,10)] = F_ACTIVE | F_HALF;
world.tiles.type[at(10,10)] = 1;
world.tiles.flags[at(9,10)] = 1 << F_LIQUID_SHIFT;
world.tiles.liquid[at(9,10)] = 255;
world.tiles.flags[at(11,15)] = F_ACTIVE;
world.tiles.type[at(11,15)] = 1;
const renderer = createTexRenderer(world,{waterfall:true});
renderer.setLightMode('C');
const stage = createCanvas(384,384).getContext('2d'), cam={x:0,y:0,z:16};
stage.setTransform(16,0,0,16,0,0);
await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('瀑布图层分块未完成')),5000);
  renderer.onBuilt(()=>{
    clearTimeout(timer);
    renderer.onBuilt(null);
    resolve();
  });
  renderer.drawWorld(stage,cam,384,384,null,0);
});
const chunk=renderer.debugChunk('0,0');
assert.ok(chunk.solids);
const calls=[], blit=stage.drawImage.bind(stage);
stage.drawImage=(image,...args)=>{
  if (image===chunk.canvas) calls.push('non-solid');
  if (image===images[0]) calls.push('fall');
  if (image===chunk.solids) calls.push('solid');
  blit(image,...args);
};
const result = renderer.drawWorld(stage,cam,384,384,null,0);
assert.ok(result.drawn>0);
assert.deepEqual([renderer.waterfallStats.drawn,renderer.waterfallStats.ms],[result.drawn,result.ms]);
assert.equal(renderer.waterfallStats.sources, 1);
assert.equal(calls[0],'non-solid');
assert.ok(calls.slice(1,-1).every(x=>x==='fall'));
assert.equal(calls.at(-1),'solid');

// 真实 11/12 贴图的八个槽。逐像素检查低 alpha 底纹去除、雨丝保留和 18 px 步长。
for (const [style, floor] of [[11, 25], [12, 51]]) {
  const image = images[style], raw = createCanvas(image.width, image.height).getContext('2d');
  raw.drawImage(image, 0, 0);
  const back = style === 12;
  const piece = { style, rain: 11, back, x: 7, y: 6, dx: 7*16, dy: 6*16, sx: 0, sy: 0, w: 16, h: 16, alpha: 1 };
  for (let phase = 0; phase < 8; phase++) {
    const ms = (phase * (back ? 3 : 1) + 0.01) * 1000 / 60;
    const frame = back ? (8-phase)%8 : phase;
    const original = raw.getImageData(frame*18, 0, 16, 16).data;
    const { ctx, n } = render(openFall, ms, { pieces: [piece], rain: true });
    const actual = ctx.getImageData(piece.dx,piece.dy,16,16).data;
    assert.equal(n, 1);
    for (let p = 3; p < actual.length; p += 4) {
      assert.equal(actual[p], original[p] > floor ? original[p] : 0, '降水样式/帧 ' + style + '/' + frame);
    }
  }
}

// 成排雨云只在显式选择降水时进路径。实际视口剔除块缓存中不可见的片。
const rainWorld = makeWorld().half(10,10).liquid(9,10,1);
for (let x=3;x<19;x++) rainWorld.solid(x,5,196);
const bounds = { x0:0,y0:0,x1:0,y1:0 }, viewCam={x:9,y:10,z:16};
const plainView=createWaterfallPlanner(rainWorld.world).forView(bounds,viewCam,80,160,false);
const rainView=createWaterfallPlanner(rainWorld.world,{rain:true}).forView(bounds,viewCam,80,160,false);
assert.ok(plainView.pieces.length > 0);
assert.ok(plainView.pieces.length < plainView.candidates);
assert.ok(plainView.pieces.every(p=>!p.rain));
assert.ok(rainView.pieces.some(p=>p.rain));
assert.ok(rainView.pieces.length > plainView.pieces.length);
assert.ok(plainView.pieces.every(p=>p.dx < 14*16 && p.dx+p.w > 9*16 && p.dy < 20*16 && p.dy+p.h > 10*16));

// —— 5. 真实世界扫描 ——
const worlds = [];
for (const arg of process.argv.slice(2)) worlds.push(resolve(arg));
if (!worlds.length) {
  worlds.push(join(homedir(), 'Documents', 'My Games', 'Terraria', 'Worlds', 'West.wld'));
}
for (const file of worlds) {
  let world;
  try { world = parseWorld(readFileSync(file)); } catch { continue; }
  applyLavaBurn(world);
  const found = findWaterfalls(world, 0, 0, world.w - 1, world.h - 1, 100000);
  const byStyle = {};
  for (const s of found) byStyle[s.style] = (byStyle[s.style] || 0) + 1;
  console.log('world', file, world.w + 'x' + world.h, 'sources', found.length, JSON.stringify(byStyle));
  if (found.length) console.log('  first', JSON.stringify(found.slice(0, 3)));
}
console.log('waterfall OK: source priority / 10px continuous shaft / mouth / landing / slopes / liquid & platform clips / 3+7 tick / RGB & alpha / Shimmer / layer order / rain atlas alpha and frame stride');