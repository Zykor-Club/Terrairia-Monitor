// 用法：node tools/check-liquid-chunk-seam.mjs West.wld [旧 tex.js 的文件 URL]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { applyLavaBurn, parseWorld } from '../client/src/world/wld.js';
import { computeLiquid } from '../client/src/world/liquid.js';
import { createTexRenderer } from '../client/src/world/tex.js';
import { findWaterfalls, traceWaterfall, waterfallFrame } from '../client/src/world/waterfall.js';
const [file, legacy] = process.argv.slice(2);
assert.ok(file, '请提供 West.wld');
const { createCanvas, Image } = createRequire(new URL('../node-render/package.json', import.meta.url))('@napi-rs/canvas');
globalThis.document = { createElement: () => createCanvas(1, 1) };
globalThis.Image = class extends Image {
  set src(url) {
    try { super.src = readFileSync(new URL(url)); }
    catch (error) { queueMicrotask(() => this.onerror?.(error)); }
  }
};
globalThis.location = { search: '?anim=0' };
const world = parseWorld(readFileSync(file));
assert.equal(world.name, 'SourceMap');
applyLavaBurn(world);
const at = (x, y) => x * world.h + y;
const cell = (x, y) => {
  const t = world.tiles, i = at(x, y);
  return { type: t.type[i], flags: t.flags[i], liquid: t.liquid[i], slope: t.slope[i], wall: t.wall[i] };
};
const tex = createTexRenderer(world);
tex.setLightMode('C');
const comps = new Map();
async function mask(x, y, dx, dy) {
  const key = (x >> 6) + ',' + (y >> 6);
  if (!comps.has(key)) comps.set(key, await tex.debugLiquidMasks(x >> 6, y >> 6));
  const res = comps.get(key);
  return Object.fromEntries(['behind','normal','composite'].map(k => {
    const g = res[k].getContext('2d');
    return [k, [...g.getImageData((x % 64) * 16 + dx, (y % 64) * 16 + dy, 1, 1).data]];
  }));
}
for (const y of [447, 448]) {
  const m = await mask(2588, y, 8, 10);
  assert.deepEqual(m.normal, [10,62,192,153]);
  assert.deepEqual(m.behind, [0,0,0,0]);
}

async function sample(renderer, z) {
  const w = 492, h = 298, cam = { x: 2586 - w / (2 * z) + 0.017, y: 448 - h / (2 * z) + 0.023, z };
  const g = createCanvas(w, h).getContext('2d');
  const tex = renderer(world, { liquidAnimation: true, waterfall: true });
  tex.setLightMode('C');
  function draw() {
    g.resetTransform(); g.fillStyle = '#d064a3'; g.fillRect(0,0,w,h);
    g.setTransform(z,0,0,z,-cam.x*z,-cam.y*z);
    g.imageSmoothingEnabled = false;
    tex.drawWorld(g,cam,w,h,null,0);
  }
  await new Promise((ok, fail) => {
    const timeout = setTimeout(() => fail(Error('SourceMap 水池建块超时')), 12000);
    const done = () => {
      if (tex.coverage(cam,w,h).missing) return;
      clearTimeout(timeout);
      tex.onBuilt(null); ok();
    };
    tex.onBuilt(done); draw(); done();
  });
  draw();
  const yy = Math.round((448-cam.y)*z), xx = Math.floor((2588.5-cam.x)*z);
  return Array.from({ length: 9 }, (_, i) => [...g.getImageData(xx, yy+i-4, 1, 1).data]);
}
for (const z of [16, 10.2, 8]) {
  const colors = await sample(createTexRenderer, z);
  assert.deepEqual(colors, Array(9).fill([89,77,180,255]), '连续水列在 y=448 的双层合成 ' + z);
  if (legacy) {
    const before = await sample((await import(legacy)).createTexRenderer, z);
    assert.ok(before.some(c => c[0] + 20 < colors[0][0]), '旧分块应复现半透明重叠线');
    console.log(z, 'x2588/y448 before', JSON.stringify(before), 'after', colors[0].join(','));
  }
}
const geom = computeLiquid(world, 2408,460,18,20);
const dark = geom.find(p => p.x === 2414 && p.y === 467), m = await mask(2414,467,8,8);
assert.deepEqual(dark, { x:2414,y:467,sx:16,sy:0,sw:16,sh:16,ox:0,oy:0,type:0,opacity:1,isSurface:true,hasWall:true });
assert.deepEqual(m, { behind:[0,0,0,0], normal:[10,62,192,153], composite:[17,47,125,255] });
console.log('2414,467', JSON.stringify({ tile:cell(2414,467), draw:dark, ...m }));

for (const [x,y] of [[2519,486],[2586,448]]) {
  assert.equal(cell(x,y).liquid, 0);
  const masks = await mask(x,y,8,8);
  assert.deepEqual([masks.behind[3], masks.normal[3]], [0,0]);
}
assert.deepEqual(cell(2520,494), { type:0, flags:0, liquid:91, slope:0, wall:0 });
assert.deepEqual(cell(2520,495), { type:60, flags:5, liquid:0, slope:1, wall:0 });
assert.deepEqual(cell(2586,447), { type:61, flags:1, liquid:255, slope:0, wall:0 });
assert.deepEqual(cell(2586,448), { type:60, flags:1, liquid:0, slope:0, wall:0 });
for (const [x,y,num] of [[2703,1964,15],[2251,2258,10]]) {
  const [src] = findWaterfalls(world,x,y,x,y,1,false);
  assert.deepEqual(src, { x, y, style:1 });
  const { cmds } = traceWaterfall(world,src);
  assert.ok(cmds.every(p => p.slow));
  assert.deepEqual([cmds[0].role,cmds[0].sx,cmds[0].sy], ['run',16,0]);
  assert.equal(cmds.filter(p => p.sy === 24).length,num);
}
assert.equal(waterfallFrame(100,1),0);
assert.equal(waterfallFrame(117,1),1);
console.log('liquid-chunk-seam OK: 3 档实际水柱、两地层颜色、存档本体与两处岩浆慢帧。');
