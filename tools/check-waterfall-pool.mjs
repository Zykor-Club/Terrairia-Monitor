// 用法：node tools/check-waterfall-pool.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createLiveWorld } from '../client/src/world/live.js';
import { F_ACTIVE, F_HALF, F_LIQUID_SHIFT, applyLavaBurn, parseWorld } from '../client/src/world/wld.js';
import { computeLiquid, DEFAULT_OPACITY } from '../client/src/world/liquid.js';
import { configureWaterfalls, createWaterfallPlanner, drawWaterfalls, traceWaterfall } from '../client/src/world/waterfall.js';

const { createCanvas, loadImage } = createRequire(new URL('../node-render/package.json', import.meta.url))('@napi-rs/canvas');
const load = path => loadImage(readFileSync(new URL('../client/assets/' + path + '.png', import.meta.url)));
const sheets = { 0: await load('waterfall/0'), 1: await load('waterfall/1') };
const water = await load('water/0');
configureWaterfalls({ canvasFactory: createCanvas, images: sheets });

const bg = [106, 128, 246];
const background = 'rgb(' + bg.join(',') + ')';
const makeScene = (amount, kind = 0) => {
  const world = createLiveWorld({ w: 64, h: 64, surface: 24, rock: 36 });
  const { flags, type, liquid } = world.tiles;
  const at = (x, y) => x * world.h + y;
  const fill = (x, y, q) => {
    liquid[at(x,y)] = q;
    flags[at(x,y)] |= (kind + 1) << F_LIQUID_SHIFT;
  };
  flags[at(20,8)] = F_ACTIVE | F_HALF;
  type[at(20,8)] = 1;
  fill(19,8,255);
  for (let x = 16; x <= 25; x++) {
    fill(x,16,amount); fill(x,17,255); fill(x,18,255);
    flags[at(x,19)] = F_ACTIVE; type[at(x,19)] = 1;
  }
  return world;
};

const rgbAt = (ctx, x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3);
const backgroundsEqual = rgb => rgb.every((c, k) => c === bg[k]);

// 图集柱心在真实源框内与普通水体的基准颜色一致，保留其它纹素的亮边。
const atlas = createCanvas(sheets[0].width, sheets[0].height).getContext('2d');
atlas.drawImage(sheets[0], 0, 0);
const poolAtlas = createCanvas(water.width, water.height).getContext('2d');
poolAtlas.drawImage(water, 0, 0);
const poolRGB = rgbAt(poolAtlas, 24, 56);
let core = -1;
for (let x = 0; x < 32 && core < 0; x++) {
  if (rgbAt(atlas, x, 32).every((c, k) => c === poolRGB[k])) core = 31 - x;
}
assert.ok(core >= 0, '真实瀑布图集须有与水体匹配的柱心');

const world = makeScene(112);
const planner = createWaterfallPlanner(world);
const pieces = planner.forChunks(0, 0, 0, 0, false).pieces;
const shaft = pieces.find(p => p.role === 'shaft' && p.y === 12);
assert.ok(shaft?.flip, '取右向瀑布的镜像柱心');
const atX = shaft.dx + core;
let maxAfter = 0, maxBefore = 0;
for (const raw of [[255,255,255],[173,193,211],[80,110,146]]) {
  const expected = poolRGB.map((v, c) => Math.round(v * raw[c] / 255 * DEFAULT_OPACITY[0] + bg[c] * (1 - DEFAULT_OPACITY[0])));
  for (const enabled of [true, false]) {
    const ctx = createCanvas(512, 320).getContext('2d');
    ctx.fillStyle = background; ctx.fillRect(0, 0, 512, 320);
    ctx.setTransform(16, 0, 0, 16, 0, 0);
    drawWaterfalls(ctx, world, 0, 0, 32, 20, 0, {
      pieces: [shaft], lightRGBAt: () => [255,255,255], waterRGBAt: enabled ? () => raw : undefined,
    });
    const actual = rgbAt(ctx, atX, shaft.dy + 8);
    const drift = Math.max(...actual.map((value, i) => Math.abs(value - expected[i])));
    if (enabled) {
      maxAfter = Math.max(maxAfter, drift);
      assert.ok(drift <= 3, '普通瀑布柱心 ' + actual + ' ≠ 静水合成 ' + expected);
    } else maxBefore = Math.max(maxBefore, drift);
  }
}
assert.ok(maxBefore > 20, '负对照必须抓到原先的透明度/调色差');

let tested = 0, maxOldGap = 0;
for (const [kind, amounts] of [[0,[32,112,176,255]],[1,[32,112,176,255]]]) {
  for (const amount of amounts) {
    const scene = makeScene(amount, kind);
    const liq = computeLiquid(scene, 1, 1, 60, 60).find(L => L.x === 21 && L.y === 16);
    const cmds = createWaterfallPlanner(scene).forChunks(0, 0, 0, 0, false).pieces;
    const p = cmds.find(p => p.role === 'pool-join' && p.x === 21 && p.y === 16);
    assert.equal(p?.poolSurface, liq.oy, '接缝必须使用普通液体的实际可见 Y');
    const shaft = cmds.find(p => p.role === 'shaft' && p.x === 21 && p.y === 15);
    assert.ok(shaft);
    const old = traceWaterfall(scene, { x:20, y:8, style: kind }).cmds.find(p => p.x===21 && p.y===16);
    maxOldGap = Math.max(maxOldGap, liq.oy - (old?.h ?? 0));
    for (const [z, phase] of [[16,0], [16,0.48], [10.2,0.76]]) {
      const ctx = createCanvas(440, 320).getContext('2d');
      ctx.fillStyle = background; ctx.fillRect(0, 0, 440, 320);
      ctx.setTransform(z, 0, 0, z, phase, phase);
      ctx.imageSmoothingEnabled = false;
      const projectedTop = p.y + liq.oy / 16 + 0.45 / z; // 模拟分块尺度造成的半像素偏差
      drawWaterfalls(ctx, scene, 0, 0, 28, 20, 0, {
        pieces: [shaft, p], waterRGBAt: () => [255,255,255], poolTopAt: () => projectedTop,
      });
      const top = Math.round(projectedTop * z + phase);
      ctx.resetTransform();
      ctx.fillStyle = kind ? '#fd2003' : '#093dbf';
      ctx.fillRect(0,top,440,32);
      const left = Math.round(shaft.dx / 16 * z + phase), right = Math.round((shaft.dx + shaft.w) / 16 * z + phase);
      const x = Math.floor(left + (core + 0.5) * (right - left) / 32);
      for (let row = Math.round(15 * z + phase) + 1; row <= top; row++) {
        assert.ok(!backgroundsEqual(rgbAt(ctx,x,row)), JSON.stringify({kind,amount,z,phase,x,row,top}));
      }
      tested++;
    }
  }
}
const worldFile = process.argv[2] ?? join(homedir(), 'Documents', 'My Games', 'Terraria', 'Worlds', 'West.wld');
const bytes = readFileSync(worldFile);
const west = parseWorld(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
applyLavaBurn(west);
for (const [source, expected] of [
  [{x:1810,y:667,style:0}, [1811,672]],
  [{x:1200,y:1915,style:1}, [1212,1940]],
]) {
  const old = traceWaterfall(west, source).cmds.at(-1);
  const revised = traceWaterfall(west, source, 100, { poolSurfaces: new Map() }).cmds.at(-1);
  assert.deepEqual([revised.x, revised.y], expected);
  assert.equal(revised.role, 'pool-join');
  const end = revised.y * 16 + revised.poolSurface;
  assert.equal(end - (old.dy + old.h), 4, JSON.stringify({source,expected}));
  assert.equal(revised.dy + revised.h - 1, end);
  maxOldGap = Math.max(maxOldGap, end - (old.dy + old.h));
}
console.log('waterfall-pool OK: 柱心最大 ΔRGB ' + maxBefore + '→' + maxAfter + '。水/岩浆 ' + tested
  + ' 组落点无露底，West 水和岩浆的旧裁剪均缺 ' + maxOldGap + ' 世界像素。');
