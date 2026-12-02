// 微光参数自检：与 LiquidRenderer.cs:683-808 的公式对拍（数值 + 语义），并扫一遍真实世界。
// 用法：node tools/check-shimmer.mjs [West.wld ...]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  shimmerWave, shimmerBaseColor, shimmerGlitterOpacity, shimmerGlitterColor,
  shimmerFrame, hslToRgb, simpleWhiteNoise, visualTicks,
} from '../client/src/world/shimmer.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

// —— 1. 波浪：360 tick 一圈，波长 10 格 ——
assert.ok(near(shimmerWave(3, 7, 0), shimmerWave(3, 7, 360)), 'wave 应以 360 tick 为周期');
assert.ok(near(shimmerWave(0, 0, 0), 0), 'wave(0,0,0) = sin(0) = 0');
assert.ok(near(shimmerWave(0, 0, 90), -1), 'wave 在 ticks=90 到达 -1');
assert.ok(near(shimmerWave(2.5, 0, 0), 1), 'x 前进 2.5 格（四分之一波长）到达峰值');
assert.ok(near(shimmerWave(5, 0, 0), 0), 'x 前进 5 格（半波长）回到 0');

// —— 2. 底色：两个常量之间差 0.1 + wave*0.4 ——
const lo = shimmerBaseColor(0, 0, 90);
const hi = shimmerBaseColor(2.5, 0, 0);
assert.deepEqual(lo.map((v) => +v.toFixed(2)), [153, 107.5, 232.9], 'wave=-1 → 偏黄的浅紫');
assert.deepEqual(hi.map((v) => +v.toFixed(2)), [185, 167.5, 246.5], 'wave=+1 → 更白');
for (let t = 0; t < 720; t += 7) {
  const c = shimmerBaseColor(11, 23, t);
  assert.ok(c[0] >= 153 - 1e-9 && c[0] <= 185 + 1e-9, 'r 在两端之间');
  assert.ok(c[1] >= 107.5 - 1e-9 && c[1] <= 167.5 + 1e-9, 'g 在两端之间');
  assert.ok(c[2] >= 232.9 - 1e-9 && c[2] <= 246.5 + 1e-9, 'b 在两端之间');
}

// —— 3. sparkle 不透明度：表面固定 0.5，液体内部可为负（原版交给 Color 夹到 0..1） ——
assert.equal(shimmerGlitterOpacity(true, 0, 0, 0), 0.5, 'top → 0.5');
assert.equal(shimmerGlitterOpacity(true, 123, 456, 789), 0.5, 'top 与坐标/时间无关');
const body = shimmerGlitterOpacity(false, 3, 7, 0);
assert.ok(Number.isFinite(body), 'body 有限');
assert.ok(near(body, shimmerGlitterOpacity(false, 3, 7, 0)), 'body 确定性');
assert.ok(Math.abs(body) < 1.5, 'body 量级合理');
const glitter = shimmerGlitterColor(false, 3, 7, 0);
assert.deepEqual(glitter.slice(0, 3), [43, 0, 255], 'hsl(h,1,0.5) 结果');
assert.ok(near(glitter[3], body), '颜色 alpha = 不透明度');

// —— 4. 帧号 0..15，且 top/body 走不同相位 ——
for (const [top, x, y, t] of [[true, 0, 0, 0], [false, 3, 7, 0], [true, 5, 9, 1234], [false, 40, 12, 9999]]) {
  const f = shimmerFrame(top, x, y, t);
  assert.ok(Number.isInteger(f) && f >= 0 && f <= 15, 'frame 0..15');
}
assert.equal(shimmerFrame(true, 0, 0, 0), 0);
assert.equal(shimmerFrame(false, 3, 7, 0), 11);
assert.equal(shimmerFrame(true, 5, 9, 1234), 14);

// —— 5. hsl / 噪声 ——
assert.deepEqual(hslToRgb(0.25, 1, 0.5), [128, 255, 0]);
assert.deepEqual(hslToRgb(0.75, 1, 0.5), [127, 0, 255]);   // 270°：浮点 0.5*255 落 126.99…，与 C# 同样取 127
assert.deepEqual(hslToRgb(0, 0, 0.5), [128, 128, 128]);
assert.equal(simpleWhiteNoise(3, 7), 2875255940);
assert.equal(simpleWhiteNoise(3, 7), simpleWhiteNoise(3, 7), '噪声确定性');
assert.notEqual(simpleWhiteNoise(3, 7), simpleWhiteNoise(4, 7), '相邻格不同');
assert.ok(visualTicks(1000) === 60 && visualTicks(0, 90) === 90, 'visualTicks = 秒 × 60');

// —— 6. 真实世界：微光格存在、颜色随 x 滚动、帧号合法 ——
for (const path of process.argv.slice(2)) {
  const buf = readFileSync(path);
  const t = buf.toString('latin1');
  // 直接扫原始存档太贵，这里只数「微光液体」的标记：借用 parseWorld 的 flags。
  const { parseWorld, F_SHIMMER } = await import('../client/src/world/wld.js');
  const world = parseWorld(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const { flags, liquid } = world.tiles;
  let cells = 0;
  const samples = [];
  for (let i = 0; i < flags.length; i++) {
    if (!(flags[i] & F_SHIMMER) || !liquid[i]) continue;
    cells++;
    if (samples.length < 4 && (i % 97) === 0) samples.push([(i / world.h) | 0, i % world.h, liquid[i]]);
  }
  assert.ok(cells > 0, path + ' 应有微光液体格');
  for (const [x, y, lv] of samples) {
    const c = shimmerBaseColor(x, y, 0);
    assert.ok(c.every((v) => Number.isFinite(v)), '真实坐标颜色有限');
    const f = shimmerFrame(false, x, y, 0);
    assert.ok(f >= 0 && f <= 15, '真实坐标帧号合法');
    assert.ok(lv > 0, '液量 > 0');
  }
  console.log('Shimmer OK: ' + path.split(/[\\/]/).pop() + ' 微光格 ' + cells.toLocaleString('en-US') + '，抽样 ' + samples.length);
}
console.log('check-shimmer OK: 公式 / 周期 / 范围 / 帧号 / 确定性 / hsl / 噪声');
