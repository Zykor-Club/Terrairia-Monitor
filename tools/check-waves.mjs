// 水面曲线自检。运行 node MapViewer/tools/check-waves.mjs。
import assert from 'node:assert/strict';
import { waveOffset } from '../client/src/world/water-waves.js';

const times = [0, 160, 320];
const samples = [
  { x: 0, y: 0, style: 0, verticalDirection: 1 },
  { x: 7, y: 2, style: 1, verticalDirection: -1 },
  { x: 63, y: 64, style: 14, verticalDirection: 1 },
];
const rows = [];
for (const { x, y, style, verticalDirection } of samples) {
  let previous = null;
  for (const t of times) {
    const wave = waveOffset(x, y, t, style);
    const { dx, dy, alpha } = wave;
    assert.ok(Math.abs(dx) <= 0.32 + 1e-12);
    assert.ok(Math.abs(dy) <= 3.2);
    assert.ok(alpha >= 0 && alpha <= 0.18 + 1e-12);
    assert.deepEqual(waveOffset(x, y, t, style), wave);
    if (previous) {
      // 周期曲线只在选定的短区间单调。
      assert.ok((dy - previous.dy) * verticalDirection > 0, `dy ${x},${y} t=${t}`);
      assert.ok((alpha - previous.alpha) * verticalDirection > 0, `alpha ${x},${y} t=${t}`);
    }
    previous = wave;
    rows.push({ x, y, style, t, dx: dx.toFixed(4), dy: dy.toFixed(4), alpha: alpha.toFixed(4) });
  }
}

const water = waveOffset(4, 1, 160);
const lava = waveOffset(4, 1, 160, 1);
const honey = waveOffset(4, 1, 160, 11);
assert.ok(Math.abs(honey.dy) < Math.abs(lava.dy) && Math.abs(lava.dy) < Math.abs(water.dy));
assert.ok(honey.alpha < lava.alpha && lava.alpha < water.alpha);

// 64 格分块边缘两侧仍采同一连续的世界坐标函数。
const left = waveOffset(64 - 1e-5, 64, 160);
const right = waveOffset(64 + 1e-5, 64, 160);
assert.ok(Math.abs(left.dy - right.dy) < 1e-4);

console.table(rows);
console.log(`check-waves: ${rows.length}/${rows.length} 样本通过，材质减振与分块边界连续性通过`);
