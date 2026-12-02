import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// node tools/check-lava-burn.mjs [MapViewer 根目录] [West.wld]
const root = resolve(process.argv[2] ?? fileURLToPath(new URL('../', import.meta.url)));
const worldPath = process.argv[3] ?? join(homedir(), 'Documents/My Games/Terraria/Worlds/West.wld');
const at = file => pathToFileURL(join(root, file));
const { F_ACTIVE, F_LIQUID_SHIFT, parseWorld, applyLavaBurn } = await import(at('client/src/world/wld.js'));

const BURN_DIRT = new Set([2, 23, 109, 199, 477, 492]);
const BURN_MUD = new Set([60, 70, 661, 662]);
const isLava = (flags, liquid, i) => liquid[i] > 0 && (((flags[i] >> F_LIQUID_SHIFT) & 3) === 2);

// ---- 合成世界：岩浆池包着草皮 / 淤泥草 ----
{
  const w = 12, h = 12;
  const n = w * h;
  const tiles = {
    type: new Uint16Array(n), wall: new Uint8Array(n), liquid: new Uint8Array(n),
    flags: new Uint8Array(n), aux: new Uint8Array(n), waux: new Uint8Array(n),
    fnum: new Uint8Array(n), wfx: new Uint8Array(n), wfy: new Uint8Array(n),
    wire: new Uint8Array(n), slope: new Uint8Array(n), half: new Uint8Array(n), coat: new Uint8Array(n),
  };
  const frames = { x: new Int16Array(n), y: new Int16Array(n), stored: new Uint8Array(n) };
  const put = (x, y, t, lava) => {
    const i = x * h + y;
    tiles.flags[i] = F_ACTIVE | (lava ? 2 << F_LIQUID_SHIFT : 0);
    tiles.type[i] = t;
    if (lava) tiles.liquid[i] = 255;
    return i;
  };
  put(4, 4, 0, true);                       // 岩浆源
  const grass = put(5, 4, 2, false);        // 草皮 → 0
  const jungle = put(3, 4, 60, false);      // 蘑菇草 → 59
  const far = put(7, 7, 2, false);          // 远离岩浆，不该动
  const stone = put(5, 6, 1, false);        // 石头，不该动
  frames.stored[grass] = 1; frames.x[grass] = 18; frames.y[grass] = 54;
  const world = { w, h, tiles, frames };
  const burned = applyLavaBurn(world);
  assert.equal(burned, 2, '合成世界只该烧 2 格，实际 ' + burned);
  assert.equal(tiles.type[grass], 0, '草皮 → 泥土');
  assert.equal(tiles.type[jungle], 59, '蘑菇草 → 淤泥');
  assert.equal(frames.stored[grass], 0, '被烧格的存盘帧要清掉');
  assert.equal(tiles.type[far], 2, '3 格外的草皮不动');
  assert.equal(tiles.type[stone], 1, '非草方块不动');
  assert.equal(applyLavaBurn(world), 0, '二次应用应幂等');
}

// ---- 真实世界 ----
const world = parseWorld(new Uint8Array(readFileSync(worldPath)));
const { w, h, tiles } = world;
const before = new Uint16Array(tiles.type);
const t0 = performance.now();
const burned = applyLavaBurn(world);
const ms = performance.now() - t0;

let changed = 0, grassLeft = 0;
for (let i = 0; i < before.length; i++) {
  if (before[i] !== tiles.type[i]) changed++;
  if ((BURN_DIRT.has(tiles.type[i]) || BURN_MUD.has(tiles.type[i])) && tiles.flags[i] & F_ACTIVE) {
    const x = (i / h) | 0, y = i - x * h;
    outer: for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      if (isLava(tiles.flags, tiles.liquid, nx * h + ny)) { grassLeft++; break outer; }
    }
  }
}
assert.equal(burned, changed, '返回的改写数应等于数组实际变化数');
assert.equal(grassLeft, 0, '烧完之后岩浆 3×3 内不该再有草，剩 ' + grassLeft);

console.log('lava-burn OK: ' + worldPath.split(/[\\/]/).pop() + ' 烧掉 ' + burned + ' 格 · ' + ms.toFixed(1) + 'ms · 剩余邻岩浆草 ' + grassLeft);
