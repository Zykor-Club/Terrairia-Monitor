import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// node tools/check-water-plants.mjs [MapViewer 根目录] [West.wld] [PNG 输出目录]
const root = resolve(process.argv[2] ?? fileURLToPath(new URL('../', import.meta.url)));
const worldPath = process.argv[3] ?? join(homedir(), 'Documents/My Games/Terraria/Worlds/West.wld');
const out = process.argv[4];
const at = file => pathToFileURL(join(root, file));
const { F_ACTIVE, F_HALF, F_LIQUID_SHIFT, parseWorld } = await import(at('client/src/world/wld.js'));
const { cattailSpan, plantDrawData } = await import(at('client/src/world/tile-render-rules.js'));
const { computeLiquid } = await import(at('client/src/world/liquid.js'));

function pond(q) {
  const w = 32, h = 32, x = 16, cattailX = 18, y = 15, root = 19;
  const tiles = {
    type: new Uint16Array(w * h), flags: new Uint8Array(w * h),
    liquid: new Uint8Array(w * h), slope: new Uint8Array(w * h),
    wall: new Uint16Array(w * h),
  };
  const frames = { x: new Int16Array(w * h), y: new Int16Array(w * h) };
  for (let xx = 11; xx <= 21; xx++) {
    for (let yy = y; yy <= root; yy++) {
      const i = xx * h + yy;
      tiles.flags[i] = 1 << F_LIQUID_SHIFT;
      tiles.liquid[i] = yy === y ? q : 255;
    }
    const floor = xx * h + root + 1;
    tiles.flags[floor] = F_ACTIVE;
    tiles.type[floor] = 1;
  }
  const i = x * h + y;
  tiles.flags[i] |= F_ACTIVE;
  tiles.type[i] = 518;
  for (const [row, frame] of [[14, 180], [15, 90], [16, 108], [17, 108], [18, 108], [19, 72]]) {
    const j = cattailX * h + row;
    tiles.flags[j] |= F_ACTIVE;
    tiles.type[j] = 519;
    frames.x[j] = frame;
  }
  return { world: { w, h, tiles, frames }, x, y, i, cattailX, root };
}

const results = [];
for (const [q, expectedTop, expectedWater] of [[0, 3, null], [64, -1, 11], [128, -5, 7], [255, -12, 0]]) {
  const { world, x, y, i, cattailX, root } = pond(q);
  const { top, height, flip } = plantDrawData(world, x, y, i, 518);
  const tag = '518 (' + x + ',' + y + ') liquid=' + q;
  assert.deepEqual([top, height, flip], [expectedTop, 16, false], tag);
  const surface = computeLiquid(world, 4, 4, 24, 24).find(p => p.x === x && p.y === y);
  assert.equal(surface?.oy ?? null, expectedWater, tag + ' 液体源偏移');
  // 518 的接水基准取帧内第 12 行。干格没有本格水面，下一格满水从第 16 行起。
  const error = Math.abs(top + 12 - (expectedWater ?? 16));
  assert(error <= 1, tag + ' 水线差=' + error);
  const stemTag = '519 (' + cattailX + ',' + root + ') liquid=' + q;
  for (let row = 14; row <= root; row++) {
    assert.deepEqual(cattailSpan(world, cattailX, row), { root, top: 14 }, stemTag + ' 茎格 y=' + row);
  }
  const stem = plantDrawData(world, cattailX, root, cattailX * world.h + root, 519);
  assert.deepEqual(stem, { top: 2, height: 16, flip: true }, stemTag);
  const overlap = root * 16 + stem.top + stem.height - (root + 1) * 16;
  assert.equal(overlap, 2, stemTag + ' 根贴池底并按原版伸入 2px');
  results.push(q + '/' + top + '/' + (expectedWater ?? 'dry') + '/' + error + '/' + overlap);
}
{
  const { world, x, y, i, cattailX, root } = pond(255);
  world.tiles.type[i - 1] = 1;
  world.tiles.flags[i - 1] = F_ACTIVE;
  assert.equal(plantDrawData(world, x, y, i, 518).top, -8, '518 (16,15) 上方实块');
  world.tiles.liquid[i] = 0;
  world.tiles.type[i + 1] = 1;
  world.tiles.flags[i + 1] = F_ACTIVE | F_HALF;
  world.tiles.liquid[i + 1] = 128;
  assert.equal(plantDrawData(world, x, y, i, 518).top, 8, '518 (16,15) 下方半砖');
  world.tiles.flags[i + 1] = F_ACTIVE;
  for (const slope of [1, 2]) {
    world.tiles.slope[i + 1] = slope;
    assert.equal(plantDrawData(world, x, y, i, 518).top, 7, '518 (16,15) 下方斜坡=' + slope);
  }
  assert.equal(plantDrawData(world, cattailX + 1, root, 0, 519).flip, false, '519 (19,19) 奇数列');
}

const world = parseWorld(readFileSync(worldPath));
assert.equal(world.name, 'SourceMap', worldPath);
const { h, tiles } = world;
for (const [x, y] of [[1996, 439], [2063, 786]]) {
  const plants = [];
  for (let xx = x - 24; xx <= x + 24; xx++) for (let yy = y - 14; yy <= y + 14; yy++) {
    const i = xx * h + yy;
    if ((tiles.flags[i] & F_ACTIVE) && (tiles.type[i] === 518 || tiles.type[i] === 519)) plants.push([xx, yy, tiles.type[i]]);
  }
  assert.deepEqual(plants, [], 'SourceMap (' + x + ',' + y + ') 49×29 机位');
}
for (const [x, y] of [[2597, 447], [2600, 447], [2602, 447]]) {
  const i = x * h + y;
  const tag = 'SourceMap 睡莲 (' + x + ',' + y + ')';
  assert.equal(tiles.type[i], 518, tag);
  assert.equal(tiles.liquid[i], 255, tag);
  assert.equal(plantDrawData(world, x, y, i, 518).top, -12, tag);
  assert.equal(computeLiquid(world, x - 12, y - 12, 25, 25).find(p => p.x === x && p.y === y)?.oy, 0, tag);
}
for (let y = 435; y <= 444; y++) {
  assert.deepEqual(cattailSpan(world, 1262, y), { root: 444, top: 435 }, 'SourceMap 香蒲 (1262,' + y + ')');
}
assert.equal(tiles.type[1262 * h + 445], 2, 'SourceMap 香蒲支撑 (1262,445)');

if (out) {
  const { createTexRenderer } = await import(at('client/src/world/tex.js'));
  const { createCanvas, Image } = createRequire(at('node-render/package.json'))('@napi-rs/canvas');
  globalThis.document = { createElement: () => createCanvas(1, 1) };
  globalThis.Image = class extends Image {
    set src(url) {
      try { super.src = readFileSync(new URL(url)); }
      catch (err) { queueMicrotask(() => this.onerror?.(err)); }
    }
  };
  mkdirSync(out, { recursive: true });
  const tex = createTexRenderer(world);
  tex.setLightMode('C');
  for (const [x, y, z] of [[1996, 439, 16], [2063, 786, 16], [2604, 448, 16], [1262, 438, 16]]) {
    const W = 640, H = 384;
    const c = createCanvas(W, H), g = c.getContext('2d');
    const cam = { x: x - W / 2 / z, y: y - H / 2 / z, z };
    await new Promise((ok, fail) => {
      const timeout = setTimeout(() => fail(new Error('SourceMap 截图超时 (' + x + ',' + y + ')')), 12000);
      const draw = () => {
        g.resetTransform();
        g.fillStyle = '#557999';
        g.fillRect(0, 0, W, H);
        g.setTransform(z, 0, 0, z, -cam.x * z, -cam.y * z);
        g.imageSmoothingEnabled = false;
        tex.drawWorld(g, cam, W, H, null);
        if (tex.coverage(cam, W, H).missing) return;
        tex.onBuilt(null);
        clearTimeout(timeout);
        ok();
      };
      tex.onBuilt(draw);
      draw();
    });
    writeFileSync(join(out, 'water-plants-' + x + '-' + y + '.png'), c.toBuffer('image/png'));
  }
}
console.log('water-plants OK: q/top/waterline/error/root-overlap = ' + results.join(', '));
console.log('SourceMap OK: 2 empty camera windows, 3 full-water lily pads, 1 rooted 10-tile cattail.');
