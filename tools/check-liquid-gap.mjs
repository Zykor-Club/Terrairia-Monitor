// 用法：node tools/check-liquid-gap.mjs [West.wld] [PixelArt_Large.wld]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLiveWorld } from '../client/src/world/live.js';
import { F_ACTIVE, F_HALF, F_LIQUID_SHIFT, F_SHIMMER, applyLavaBurn, parseWorld } from '../client/src/world/wld.js';
import { createTexRenderer } from '../client/src/world/tex.js';

const require = createRequire(new URL('../node-render/package.json', import.meta.url));
const { createCanvas, Image } = require('@napi-rs/canvas');
globalThis.document = { createElement: () => createCanvas(1, 1) };
globalThis.Image = class extends Image {
  set src(url) { super.src = readFileSync(new URL(url)); }
};

const TILE = 16, CHUNK = 64, sky = [11, 3, 7];
function put(world, x, y, { block = false, half = false, slope = 0, liquid = 0, kind = 0 } = {}) {
  const i = x * world.h + y, t = world.tiles;
  t.type[i] = block ? 58 : 0;
  const flag = kind === 3 ? (F_SHIMMER | (1 << F_LIQUID_SHIFT)) : ((kind + 1) << F_LIQUID_SHIFT);
  t.flags[i] = (block ? F_ACTIVE : 0) | (half ? F_HALF : 0) | (liquid ? flag : 0);
  t.liquid[i] = liquid;
  t.slope[i] = slope;
  t.half[i] = half ? 1 : 0;
}

async function render(world, cam, width, height, mode = 'C', animation = true) {
  const tex = createTexRenderer(world, { torchAnimation: animation });
  tex.setLightMode(mode);
  const canvas = createCanvas(width, height), g = canvas.getContext('2d');
  const draw = () => {
    g.resetTransform();
    g.fillStyle = 'rgb(' + sky.join(',') + ')';
    g.fillRect(0, 0, width, height);
    g.setTransform(cam.z, 0, 0, cam.z, -cam.x * cam.z, -cam.y * cam.z);
    g.imageSmoothingEnabled = false;
    tex.drawWorld(g, cam, width, height, null, 0);
  };
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(world.name + ' @ ' + JSON.stringify(cam) + ' 分块构建超时')), 12000);
    const tick = () => {
      draw();
      if (tex.coverage(cam, width, height).missing) return;
      tex.onBuilt(null);
      clearTimeout(timer);
      resolve();
    };
    tex.onBuilt(tick);
    tick();
  });
  assert.equal(tex.stats().failed, 0, world.name + ' 分块构建失败');
  return { tex, g };
}
function pixels(canvas, x, y) {
  return canvas.getContext('2d').getImageData((x % CHUNK) * TILE, (y % CHUNK) * TILE, TILE, TILE).data;
}
const alphaAt = (tile, x, y) => tile[(y * TILE + x) * 4 + 3];
const maxAlpha = tile => tile.reduce((max, value, i) => i % 4 === 3 ? Math.max(max, value) : max, 0);
// TileDrawing.cs:1580–1603：坡面由 2px 宽竖条组成。
function contactPlane(shape, px) {
  const stair = Math.floor(px / 2) * 2;
  if (shape === 'half') return 8;
  if (shape === 'slope1') return stair;
  if (shape === 'slope2') return 14 - stair;
  if (shape === 'slope3') return 16 - stair;
  if (shape === 'slope4') return stair + 2;
  return 0;
}
const isUnderneath = shape => shape === 'slope3' || shape === 'slope4';
function assertContact(label, x, y, tile, shape) {
  const underneath = isUnderneath(shape);
  for (let px = 0; px < TILE; px++) {
    const plane = contactPlane(shape, px);
    const first = underneath ? Math.max(0, plane - 4) : plane;
    const last = underneath ? plane : Math.min(16, plane + 4);
    for (let py = first; py < last; py++) {
      assert.equal(alphaAt(tile, px, py), 255, label + ' 格 (' + x + ',' + y + ') 格内 (' + px + ',' + py + ') 露底');
    }
  }
}
function assertSideContact(label, x, y, tile, shape, side) {
  const underneath = isUnderneath(shape), start = side > 0 ? 12 : 0;
  for (let px = start; px < start + 4; px++) {
    const plane = contactPlane(shape, px);
    for (let py = underneath ? 0 : plane; py < (underneath ? plane : TILE); py++) {
      assert.equal(alphaAt(tile, px, py), 255,
        label + ' 侧边格 (' + x + ',' + y + ') 格内 (' + px + ',' + py + ') 露底');
    }
  }
}
function chunk(tex, x, y) {
  const result = tex.debugChunk(Math.floor(x / CHUNK) + ',' + Math.floor(y / CHUNK));
  assert(result, '未取得生产分块，格 (' + x + ',' + y + ')');
  return result;
}

const fixture = createLiveWorld({ w: 128, h: 64, surface: 4, rock: 28 });
const cases = [];
const shapes = ['full', 'half', 'half-suspended', 'slope1', 'slope2', 'slope3', 'slope4'];
const liquidNames = ['水', '岩浆', '蜂蜜', '微光'];
for (let kind = 0; kind < liquidNames.length; kind++) {
  for (const [j, name] of shapes.entries()) {
    const x = 10 + j * 15, y = 10 + kind * 13;
    const half = name.startsWith('half');
    const slope = name.startsWith('slope') ? Number(name.at(-1)) : 0;
    put(fixture, x, y, { block: true, half, slope });
    if (name === 'full') {
      // 实仓缺口来自左邻半砖的小图和本格帧透明边，合成世界也走该分支。
      put(fixture, x - 1, y, { block: true, half: true });
      put(fixture, x - 1, y + 1, { block: true });
    }
    if (name === 'half') put(fixture, x, y + 1, { block: true });
    const liquidY = y + (slope >= 3 ? 1 : -1);
    for (let dx = -2; dx <= 2; dx++) {
      put(fixture, x + dx, liquidY, { liquid: 255, kind });
      put(fixture, x + dx, liquidY + (slope >= 3 ? 1 : -1), { liquid: 255, kind });
    }
    const isRightOpen = slope === 1 || slope === 3;
    const side = isRightOpen || name === 'full' ? 1 : -1;
    put(fixture, x + side, y, { liquid: 255, kind });
    cases.push({ x, y, liquidY, kind, name, side, shape: half ? 'half' : name });
  }
}
const dry = { x: 116, y: 57 };
put(fixture, dry.x, dry.y, { block: true });
put(fixture, dry.x - 1, dry.y, { block: true, half: true });
put(fixture, dry.x - 1, dry.y + 1, { block: true });
const hanging = { x: 117, y: 40 };
put(fixture, hanging.x, hanging.y, { block: true, half: true });
fixture.name = 'fixture';
const { tex } = await render(fixture, { x: 0, y: 0, z: 4 }, 512, 256);
const inspections = await Promise.all([tex.debugLiquidMasks(0, 0), tex.debugLiquidMasks(1, 0)]);
for (const { x, y, liquidY, kind, name, shape, side } of cases) {
  const group = liquidNames[kind] + '/' + name, prod = chunk(tex, x, y);
  const masks = inspections[Math.floor(x / CHUNK)];
  const block = pixels(prod.canvas, x, y), raw = pixels(masks.composite, x, y);
  for (const [label, data] of [[group, block], [group + '/inspect', raw]]) {
    assertContact(label, x, y, data, shape);
    assertSideContact(label, x, y, data, shape, side);
  }
  if (shape !== 'full') {
    const back = pixels(masks.behind, x, y), front = pixels(masks.normal, x, y);
    for (let px = 0; px < TILE; px++) for (let py = 0; py < TILE; py++) {
      const below = py >= contactPlane(shape, px);
      if (below !== isUnderneath(shape)) continue;
      const a = alphaAt(back, px, py), b = alphaAt(front, px, py);
      assert.ok(!a || !b, group + ' 同液种开口重复覆盖 (' + x + ',' + y + ') (' + px + ',' + py + ')');
      const expected = Math.round(b + a * (1 - b / 255));
      assert(Math.abs(alphaAt(raw, px, py) - expected) <= 1,
        group + ' 填入了真实开口 (' + x + ',' + y + ') 格内 (' + px + ',' + py + ')');
    }
  }
  const expected = [153, 242, 242, 191][kind];
  assert.equal(maxAlpha(pixels(masks.normal, x, liquidY)), expected, group + ' 普通液体透明度 (' + x + ',' + liquidY + ')');
}
assert(alphaAt(pixels(chunk(tex, dry.x, dry.y).canvas, dry.x, dry.y), 0, 0) < 255,
  '干燥半砖接缝仍应显示原图 bevel (116,57)');
const hangingTile = pixels(chunk(tex, hanging.x, hanging.y).canvas, hanging.x, hanging.y);
assert.equal(alphaAt(hangingTile, 8, 4), 0, '悬空半砖开口仍应透明 (117,40)');
assert.equal(alphaAt(hangingTile, 8, 12), 255, '悬空半砖底沿在第 12 行 (117,40)');
console.log('liquid-gap fixture OK: ' + cases.length + ' cases (4 liquids × 7 shapes), dry bevel, half cap, original liquid alpha.');

const west = process.argv[2] ?? join(homedir(), 'Documents/My Games/Terraria/Worlds/West.wld');
const pixel = process.argv[3] ?? fileURLToPath(new URL('../../_mstest/tshock/Worlds/PixelArt_Large.wld', import.meta.url));
function worldFrom(path) {
  const world = parseWorld(readFileSync(path));
  applyLavaBurn(world);
  return world;
}
{
  const world = worldFrom(west);
  assert.equal(world.name, 'SourceMap');
  assert.equal(world.tiles.liquid[747 * world.h + 2287], 255, 'SourceMap 满岩浆 (747,2287)');
  assert(world.tiles.flags[746 * world.h + 2288] & F_HALF, 'SourceMap 半砖 (746,2288)');
  const cam = { x: 712.5625, y: 2261.3125, z: 16 };
  for (const [mode, animation] of [['C', true], ['C', false], ['B', true]]) {
    const { tex, g } = await render(world, cam, 878, 470, mode, animation);
    const prod = chunk(tex, 747, 2288);
    assertContact('SourceMap 整砖 ' + mode, 747, 2288, pixels(prod.canvas, 747, 2288), 'full');
    assertContact('SourceMap 半砖 ' + mode, 746, 2288, pixels(prod.canvas, 746, 2288), 'half');
    assert.equal(maxAlpha(pixels(prod.canvas, 747, 2287)), 242, '相邻满岩浆 alpha (747,2287)');
    const edge = g.getImageData(565, 428, 1, 2).data;
    for (let i = 0; i < 8; i += 4) {
      assert.notDeepEqual([...edge.slice(i, i + 3)], sky, 'SourceMap 屏幕 (' + 565 + ',' + (428 + i / 4) + ') 露底，亮度 ' + mode);
    }
    if (mode === 'C' && animation) {
      const masks = await tex.debugLiquidMasks(11, 35);
      assert.deepEqual(pixels(prod.canvas, 747, 2288), pixels(masks.composite, 747, 2288), '生产与 inspect 在缝隙处同帧');
    }
  }
  console.log('SourceMap OK: (747,2287), (746–747,2288), screen (565,428–429), light=C/B, animation on/off.');
}

{
  const world = worldFrom(west);
  // 微光不走分块烘焙（tex.js 的 drawShimmer 在屏幕空间画），所以它必须自己套用
  // chunkDestination 的设备像素吸附，否则池底/池边和物块之间会漏出 1–2 px 的背景色（m16433）。
  const hits = [];
  for (let x = 1245; x <= 1256; x++) {
    for (let y = 1194; y <= 1205; y++) {
      const i = x * world.h + y;
      if (!(world.tiles.flags[i] & F_SHIMMER) || world.tiles.liquid[i] !== 255) continue;
      const below = i + 1, side = (x + 1) * world.h + y;
      const solidBelow = world.tiles.liquid[below] === 0 && Boolean(world.tiles.flags[below] & F_ACTIVE);
      const solidSide = world.tiles.liquid[side] === 0 && Boolean(world.tiles.flags[side] & F_ACTIVE);
      if (solidBelow || solidSide) hits.push({ x, y, solidBelow, solidSide });
    }
  }
  assert(hits.length >= 4, 'SourceMap 微光池贴物块的格子太少：' + hits.length);
  const cam = { x: 1244, y: 1193, z: 16 }, W = 240, H = 280;
  const { g } = await render(world, cam, W, H, 'C', true);
  const img = g.getImageData(0, 0, W, H).data;
  const isSky = (px, py) => {
    if (px < 0 || py < 0 || px >= W || py >= H) return false;
    const o = ((py * W) + px) * 4;
    return img[o] === sky[0] && img[o + 1] === sky[1] && img[o + 2] === sky[2] && img[o + 3] === 255;
  };
  let leaked = 0;
  for (const { x, y, solidBelow, solidSide } of hits) {
    const px0 = Math.round((x - cam.x) * 16), py0 = Math.round((y - cam.y) * 16);
    for (let px = px0 + 1; px < px0 + 15; px++) {
      if (solidBelow) for (let py = py0 + 13; py <= py0 + 17; py++) if (isSky(px, py)) leaked++;
      if (solidSide) for (let py = py0 + 1; py < py0 + 15; py++) if (isSky(px0 + 17, py)) leaked++;
    }
  }
  assert.equal(leaked, 0, 'SourceMap 微光池与物块之间露底 ' + leaked + ' 像素');
  console.log('SourceMap shimmer OK: ' + hits.length + ' 个贴物块格，池底/池边无露底像素。');
}{
  const world = worldFrom(pixel);
  assert.equal(world.name, 'PixelArt_Large');
  const x = 133, y = 2288;
  assert.equal(world.tiles.liquid[x * world.h + y - 1], 255, 'PixelArt_Large 满岩浆 (133,2287)');
  assert(world.tiles.flags[(x - 1) * world.h + y] & F_HALF, 'PixelArt_Large 半砖 (132,2288)');
  const { tex } = await render(world, { x: 125, y: 2280, z: 16 }, 320, 300);
  const prod = chunk(tex, x, y);
  assertContact('PixelArt_Large 整砖', x, y, pixels(prod.canvas, x, y), 'full');
  assertContact('PixelArt_Large 半砖', x - 1, y, pixels(prod.canvas, x - 1, y), 'half');
  console.log('PixelArt_Large OK: (133,2287), (132–133,2288), production solid edges opaque.');
}
