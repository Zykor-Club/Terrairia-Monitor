// 原版静态 Color 回归：保留 seq 52 的 14 项，并检查两轮扫线的轴序。
// 跑法：node MapViewer/tools/check-light.mjs（在仓库根），或 cd MapViewer && node tools/check-light.mjs
// 容差每通道 ±2；水面期望区间含原版 0.98–0.99 的逐格抖动。
import assert from 'node:assert/strict';
import { createLighting } from '../client/src/world/light.js';
import { F_ACTIVE, F_LIQUID_SHIFT, COAT_FULLBRIGHT_BLOCK } from '../client/src/world/wld.js';

const W = 128, H = 320, X = 64, Y = 80;
const TORCH = [1, 0.95, 0.8]; // TorchID.cs:137
const rgb8 = (rgb, ...steps) => rgb.map((v, c) =>
  Math.min(255, Math.trunc(v * steps.reduce((p, a) => p * (a[c] ?? a), 1) * 306))
);

function world(solid = false, worldSurface = 24) {
  const n = W * H;
  return {
    w: W, h: H, worldSurface,
    tiles: {
      type: new Uint16Array(n).fill(solid ? 1 : 0),
      flags: new Uint8Array(n).fill(solid ? F_ACTIVE : 0),
      liquid: new Uint8Array(n), wall: new Uint16Array(n),
      slope: new Uint8Array(n), half: new Uint8Array(n), coat: new Uint8Array(n)
    },
    frames: { x: new Int16Array(n), y: new Int16Array(n) }
  };
}

function place(w, type, x = X, y = Y) {
  const i = x * H + y;
  w.tiles.type[i] = type;
  w.tiles.flags[i] |= F_ACTIVE;
  return i;
}

function wet(w, i, amount) {
  w.tiles.flags[i] |= 1 << F_LIQUID_SHIFT;
  w.tiles.liquid[i] = amount;
}

const rows = [];
function probe(label, w, x, y, low, high = low, tolerance = 2) {
  const light = createLighting(w);
  light.setMode('A');
  light.setTime(12);
  const { px } = light.compute(x - 4, y - 4, 9, 9);
  const k = (4 * 9 + 4) * 4;
  const actual = Array.from(px.subarray(k, k + 3));
  const pass = px[k + 3] === 255 && actual.every((v, c) =>
    v >= low[c] - tolerance && v <= high[c] + tolerance
  );
  rows.push({
    case: label, actual: actual.join('/'),
    expected: low.map((v, c) => v === high[c] ? v : v + '..' + high[c]).join('/'),
    tolerance, pass
  });
}

const dark = [0, 0, 0];
probe('Underground air', world(), X, Y, dark);
probe('Solid rock', world(true), X, Y, dark);

const stoneTorch = world(true);
let i = place(stoneTorch, 4);
probe('Lit torch center', stoneTorch, X, Y, rgb8(TORCH));
probe('Torch -> first rock', stoneTorch, X + 1, Y, rgb8(TORCH, 0.91));
probe('Torch -> second rock', stoneTorch, X + 2, Y, rgb8(TORCH, 0.91, 0.56));
stoneTorch.frames.x[i] = 66;
probe('Unlit torch frame', stoneTorch, X, Y, dark);

const waterTorch = world(true);
i = place(waterTorch, 4);
waterTorch.tiles.flags[i - 1] = 0;
wet(waterTorch, i - 1, 255);
const water = f => [0.88 * 0.91 * f, 0.96 * 0.91 * f, 1.015 * 0.91 * f];
wet(waterTorch, i, 128);
probe('Torch cell: water 128 / air mask', waterTorch, X + 1, Y, rgb8(TORCH, 0.91));
wet(waterTorch, i, 129);
probe('Torch cell: water 129 / water mask', waterTorch, X + 1, Y,
  rgb8(TORCH, water(0.98)), rgb8(TORCH, water(0.99)));
wet(waterTorch, (X + 1) * H + Y, 255);
probe('Waterlogged rock keeps solid mask', waterTorch, X + 2, Y,
  rgb8(TORCH, water(0.98), 0.56), rgb8(TORCH, water(0.99), 0.56));

const sky = world(false, 74);
probe('Midday at worldSurface', sky, X, 74, [255, 255, 255]);
probe('Air 4 cells below worldSurface', sky, X, 78, rgb8([1, 1, 1], 0.91 ** 4));
const room = world(false, 74);
room.tiles.wall.fill(1);
probe('Sun blocked by background wall', room, X, 50, dark);

const glow = world(true);
glow.tiles.coat[X * H + Y] = COAT_FULLBRIGHT_BLOCK;
probe('Coating does not enter light field', glow, X, Y, dark);
probe('Coating does not illuminate neighbor', glow, X + 1, Y, dark);

function zigzag(verticalFirst) {
  const w = world(true);
  place(w, 4);
  let x = X, y = Y;
  for (let leg = 0; leg < 4; leg++) {
    const vertical = (leg % 2 === 0) === verticalFirst;
    for (let step = 0; step < 2; step++) {
      if (vertical) y++;
      else x++;
      const i = x * H + y;
      w.tiles.type[i] = 0;
      w.tiles.flags[i] = 0;
    }
  }
  return w;
}

// LightMap.cs:86–109：Y-X-Y-X。顺序一致的走廊能经过全部八个空气出发格。
probe('Y-X-Y-X: eight air departures', zigzag(true), X + 4, Y + 4, rgb8(TORCH, 0.91 ** 8));
// 旋转走廊旧值 [143,136,115] → [33,31,26]：轴序用尽后，最亮路径必须抄近路，
// 八步里有三个固体出发格。松弛旧实现会沿连续空气完成八步（LightMap.cs:93–109、:173–202）。
probe('X-Y-X-Y: three solid departures', zigzag(false), X + 4, Y + 4,
  rgb8(TORCH, 0.91 ** 5, 0.56 ** 3));

console.table(rows);
const failed = rows.filter(row => !row.pass);
assert.equal(failed.length, 0, failed.map(row => row.case).join(', '));
console.log(`check-light: ${rows.length}/${rows.length} 通过`);
