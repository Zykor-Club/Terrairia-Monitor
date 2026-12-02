// 用法：node tools/check-liquid-seam.mjs [West.wld] [PixelArt_Large.wld]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTexRenderer } from '../client/src/world/tex.js';
import { F_LIQUID_SHIFT, applyLavaBurn, parseWorld } from '../client/src/world/wld.js';

const require = createRequire(new URL('../node-render/package.json', import.meta.url));
const { createCanvas, Image } = require('@napi-rs/canvas');
globalThis.document = { createElement: () => createCanvas(1, 1) };
globalThis.Image = class extends Image {
  set src(url) {
    super.src = readFileSync(new URL(url));
  }
};

const TILE = 16, CHUNK = 64;
const SKY = '#0b0307';
const SCREEN_WIDTH = 856, SCREEN_HEIGHT = 402;
const table = [];

function load(path) {
  const world = parseWorld(readFileSync(path));
  applyLavaBurn(world);
  return world;
}

function assertLava(world, x0, x1, y) {
  const { type, flags, liquid, wall } = world.tiles;
  for (let x = x0; x <= x1; x++) {
    const i = x * world.h + y;
    assert.deepEqual([type[i], flags[i], liquid[i], wall[i]], [0, 2 << F_LIQUID_SHIFT, 255, 0],
      world.name + ' (' + x + ',' + y + ') 应是无墙的空格满岩浆');
  }
}

async function warm(world, cam, light, animation) {
  const tex = createTexRenderer(world, { torchAnimation: animation });
  tex.setLightMode(light);
  const canvas = createCanvas(SCREEN_WIDTH, SCREEN_HEIGHT);
  const g = canvas.getContext('2d');
  const draw = () => {
    g.resetTransform();
    g.fillStyle = SKY;
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.setTransform(cam.z, 0, 0, cam.z, -cam.x * cam.z, -cam.y * cam.z);
    g.imageSmoothingEnabled = false;
    tex.drawWorld(g, cam, canvas.width, canvas.height, null, 0);
    tex.drawTrees(g, cam, canvas.width, canvas.height);
  };
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error(world.name + ' 构建超时 ' + JSON.stringify(cam))), 15000);
    const tick = () => {
      draw();
      const cov = tex.coverage(cam, canvas.width, canvas.height);
      if (!cov.need || cov.missing) return;
      clearTimeout(timeout);
      tex.onBuilt(null);
      resolve();
    };
    tex.onBuilt(tick);
    tick();
  });
  assert.equal(tex.stats().failed, 0, world.name + ' 分块构建失败');
  return { tex, g };
}

const brightness = (data, i) => data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;

function checkRow(row, label) {
  let max = 0;
  for (let i = 4; i < row.length; i += 4) {
    const before = brightness(row, i - 4), after = brightness(row, i);
    const delta = Math.abs(after - before) / Math.max(1, before, after);
    assert(delta <= 0.25, label + ' 像素 ' + (i / 4 - 1) + '→' + i / 4 + ' 亮度跳变 ' + (delta * 100).toFixed(2) + '%');
    max = Math.max(max, delta);
  }
  return max;
}

function checkChunk({ tex, world, x0, x1, y, masks }) {
  assertLava(world, x0, x1, y);
  const cx = Math.floor(x0 / CHUNK), cy = Math.floor(y / CHUNK);
  assert.equal(Math.floor(x1 / CHUNK), cx, '检查范围应落在一个生产块中');
  const part = tex.debugChunk(cx + ',' + cy);
  assert(part && !part.stale, '生产块未加载 (' + cx + ',' + cy + ')');
  const rect = [(x0 % CHUNK) * TILE, (y % CHUNK) * TILE, (x1 - x0 + 1) * TILE, TILE];
  const area = (canvas) => canvas.getContext('2d').getImageData(...rect).data;
  const pixels = area(part.canvas);
  const width = rect[2] * 4;
  let max = 0;
  for (let k = 0; k < TILE; k++) {
    max = Math.max(max, checkRow(pixels.subarray(k * width, (k + 1) * width),
      world.name + ' (' + x0 + '–' + x1 + ',' + y + ') 行 ' + k));
  }
  if (masks) {
    assert.equal(part.front ?? null, null, world.name + ' 目标生产块应没有前景补片');
    const back = area(masks.behind), normal = area(masks.normal);
    for (let k = 3; k < pixels.length; k += 4) {
      assert.equal(back[k], 0, world.name + ' 同材质岩浆不应有背水覆盖，像素 ' + ((k - 3) / 4));
      assert.equal(normal[k], 242, world.name + ' 普通岩浆覆盖应完整，像素 ' + ((k - 3) / 4));
    }
    assert.deepEqual(pixels, normal, world.name + ' 关光照的生产结果应与普通岩浆层逐像素相同');
    assert.deepEqual(pixels, area(masks.composite), world.name + ' 生产和 inspect 合成应逐像素相同');
  }
  return (max * 100).toFixed(2) + '%';
}

const west = process.argv[2] ?? join(homedir(), 'Documents/My Games/Terraria/Worlds/West.wld');
const pixel = process.argv[3] ?? fileURLToPath(new URL('../../_mstest/tshock/Worlds/PixelArt_Large.wld', import.meta.url));
const world = load(west);
assert.equal(world.name, 'SourceMap');
for (let y = 2276; y <= 2292; y++) {
  assert.equal(world.tiles.type[1641 * world.h + y], 633, 'SourceMap 岸壁 (1641,' + y + ')');
  assertLava(world, 1642, 1642, y);
}
assert.equal(world.tiles.type[1647 * world.h + 2288], 633, 'SourceMap 右岸 (1647,2288)');

const cam = { x: 1615.25, y: 2277.6875, z: 16 };
for (const [light, animation] of [['C', true], ['C', false], ['B', true]]) {
  const { tex, g } = await warm(world, cam, light, animation);
  // 1647,2288 是灰烬草，2288 仅检查同材质岩浆直到 1646。
  const masks = light === 'C' ? await tex.debugLiquidMasks(25, 35) : null;
  for (const [x0, x1, y] of [[1644, 1647, 2293], [1642, 1646, 2288]]) {
    const max = checkChunk({ tex, world, x0, x1, y, masks });
    table.push({ world: world.name, light, animation, row: '(' + x0 + '–' + x1 + ',' + y + ')', max });
  }
  const row = g.getImageData(460, 250, 64, 1).data;
  const max = checkRow(row, 'SourceMap 屏幕 (460–523,250), light=' + light);
  const sample = x => [...g.getImageData(x, 250, 1, 1).data].slice(0, 3).join('/');
  console.log('SourceMap screen light=' + light + ' anim=' + animation + ': x496=' + sample(496) +
    ' x500=' + sample(500) + ' x504=' + sample(504) + ', max adjacent delta=' + (max * 100).toFixed(2) + '%.');
}
const other = load(pixel);
assert.equal(other.name, 'PixelArt_Large');
{
  const { tex } = await warm(other, { x: 112, y: 2277, z: 16 }, 'C', true);
  const masks = await tex.debugLiquidMasks(2, 35);
  const max = checkChunk({ tex, world: other, x0: 133, x1: 137, y: 2287, masks });
  table.push({ world: other.name, light: 'C', animation: true, row: '(133–137,2287)', max });
}
console.table(table);
console.log('liquid-seam OK: 7 homogeneous lava rows, 3 screen checks, production / inspect masks.');
