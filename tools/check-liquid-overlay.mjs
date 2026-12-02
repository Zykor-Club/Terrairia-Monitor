// 用法：node tools/check-liquid-overlay.mjs [West.wld]
// 校验前景液体盖实体：只染已画出的精灵像素、按液体种类/液量取色、干燥格不染、精灵外不染。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseWorld } from '../client/src/world/wld.js';
import { drawLiquidOverlay } from '../client/src/world/liquid-overlay.js';

const require = createRequire(new URL('../node-render/package.json', import.meta.url));
const { createCanvas } = require('@napi-rs/canvas');

const TILE = 16;

function synthWorld(w, h) {
  const n = w * h;
  return { w, h, tiles: { type: new Uint16Array(n), wall: new Uint8Array(n), liquid: new Uint8Array(n), flags: new Uint16Array(n), aux: new Uint8Array(n), waux: new Uint8Array(n) } };
}
function putLiq(world, x, y, kind, amount = 255) {
  const i = x * world.h + y;
  world.tiles.flags[i] = kind === 3 ? (0x40 | (1 << 4)) : ((kind + 1) << 4);   // F_LIQUID_SHIFT = 4：1 水 / 2 岩浆 / 3 蜂蜜；F_SHIMMER = 0x40
  world.tiles.liquid[i] = amount;
}
const near = (a, b, tol = 3) => Math.abs(a - b) <= tol;

// —— 1. 合成世界：四种液体各一格 ——
{
  const world = synthWorld(8, 8);
  putLiq(world, 3, 3, 0);   // 水
  putLiq(world, 4, 3, 1);   // 岩浆
  putLiq(world, 3, 4, 2);   // 蜂蜜
  putLiq(world, 4, 4, 3);   // 微光
  const cv = createCanvas(64, 64);          // 8 格 × 8 px
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(3 * 8, 3 * 8, 24, 24);       // 假装一个 3×3 格的白色精灵
  const n = drawLiquidOverlay(ctx, world, { x: 0, y: 0 }, 8, [[3 * TILE, 3 * TILE, 6 * TILE, 6 * TILE]]);
  assert.equal(n, 4, '四格液体都应被覆盖');
  const px = (x, y) => { const d = ctx.getImageData(x, y, 1, 1).data; return [d[0], d[1], d[2], d[3]]; };
  const center = (tx, ty) => px(tx * 8 + 4, ty * 8 + 4);
  const water = center(3, 3), lava = center(4, 3), honey = center(3, 4), shimmer = center(4, 4);
  assert.ok(near(water[0], 132) && near(water[1], 158) && near(water[2], 223), '水染色 ' + water);
  assert.ok(near(lava[0], 254) && near(lava[1], 132) && near(lava[2], 116), '岩浆染色 ' + lava);
  assert.ok(near(honey[0], 255) && near(honey[1], 206) && near(honey[2], 134), '蜂蜜染色 ' + honey);
  assert.ok(near(shimmer[0], 255) && near(shimmer[1], 241) && near(shimmer[2], 255), '微光染色 ' + shimmer);
  assert.deepEqual(center(5, 3), [255, 255, 255, 255], '干燥格不该被染');
  assert.deepEqual(px(4, 4), [0, 0, 0, 0], '精灵外（透明）不该被染');
}

// —— 2. 液量按比例：半格液量染色更淡 ——
{
  const world = synthWorld(4, 4);
  putLiq(world, 1, 1, 0, 128);
  const cv = createCanvas(32, 32), ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 32, 32);
  drawLiquidOverlay(ctx, world, { x: 0, y: 0 }, 8, [[0, 0, 32, 32]]);
  const d = ctx.getImageData(1 * 8 + 4, 1 * 8 + 4, 1, 1).data;
  assert.ok(near(d[0], 193) && near(d[1], 206) && near(d[2], 239), '半液量应更淡 ' + [d[0], d[1], d[2]]);
}

// —— 3. 真实世界：岩浆湖中心取几格，必须染到且不含干燥格 ——
{
  const wld = process.argv[2] || join(homedir(), 'Documents/My Games/Terraria/Worlds/West.wld');
  const world = parseWorld(readFileSync(wld));
  const cx = 740, cy = 2276, s = 8;
  const cv = createCanvas(16 * s * 4, 16 * s * 4), ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
  const cam = { x: cx - 2, y: cy - 2 };
  const n = drawLiquidOverlay(ctx, world, cam, s, [[(cx - 2) * TILE, (cy - 2) * TILE, (cx + 2) * TILE, (cy + 2) * TILE]]);
  assert.ok(n > 0, '真实岩浆湖应至少覆盖一格，实际 ' + n);
  // 顶部两行是空气/岩浆之上，不该出现岩浆色
  const top = ctx.getImageData(0, 0, cv.width, 1).data;
  let dark = 0;
  for (let x = 0; x < cv.width; x++) if (top[x * 4] < 200) dark++;
  assert.equal(dark, 0, '视口外沿正常精灵不该被染');
  console.log('liquid-overlay real-world OK: ' + wld.split(/[\\/]/).pop() + ' 染 ' + n + ' 格');
}

console.log('liquid-overlay OK: 4 液体取色 / 液量比例 / 干燥格 / 精灵外 / 真实岩浆湖');
