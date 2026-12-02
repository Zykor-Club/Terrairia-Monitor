// 用法：node MapViewer/tools/check-light-emitters.mjs [West.wld PixelArt_Large.wld]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIGHTED, WALL_LIGHTED, TILE_CASE_IDS, TORCH_COLORS, emitterScene, tileEmission, wallEmission, mixLiquidLight } from '../client/src/world/light-sources.js';
import { paintColor } from '../client/src/world/paint.js';
import { F_ACTIVE, parseWorld } from '../client/src/world/wld.js';

const source = new URL('../../_analysis/decompiled/terraria1461n/Terraria/', import.meta.url);
const read = file => readFileSync(new URL(file, source), 'utf8');
const main = read('Main.cs');
const expected = new Set([...main.matchAll(/tileLighted\[(\d+)\] = true;/g)].map(m => Number(m[1])));
// Main.cs:10622–10629 的唯一动态索引赋值。
assert.match(main, /for \(int num3 = 255; num3 <= 268; num3\+\+\)[\s\S]{0,180}if \(num3 > 261\)\s*\{\s*tileLighted\[num3\] = true;/);
for (let id = 262; id <= 268; id++) expected.add(id);
assert.deepEqual([...LIGHTED.keys()].filter(i => LIGHTED[i]), [...expected].sort((a, b) => a - b));
console.log(`LIGHTED: ${expected.size} = ${LIGHTED.reduce((a, b) => a + b)} (Main.cs)`);
assert.equal(TORCH_COLORS.length, 24);
const torch = read('ID/TorchID.cs');
for (const style of [0, 1, 2, 5, 8, 9]) {
  const match = torch.match(new RegExp('array\\[' + style + '\\] = new ConstantTorchLight\\(([^)]+)\\)'));
  const rgb = match[1].split(',').map(v => Number(v.trim().replace(/f$/, '')));
  assert.deepEqual(tileEmission(4, 22, style * 22 + 19), rgb, 'TorchID ' + style);
}
assert.deepEqual(tileEmission(4, 66, 0), [0, 0, 0]);
assert.deepEqual(tileEmission(4, 0, 7 * 22, 0, emitterScene({ demonTorch: 0 })), [1, 0.3, 0.5]);
assert.deepEqual(tileEmission(4, 0, 7 * 22, 0, emitterScene({ demonTorch: 1 })), [0.5, 0.3, 1]);
assert.deepEqual(tileEmission(4, 0, 14 * 22, 0, emitterScene({ discoR: 1, discoG: 0.25, discoB: 0.5 })), [1, 0.25, 0.5]);
assert.deepEqual(tileEmission(4, 0, 14 * 22), [1, 1, 1]);
assert(tileEmission(4, 0, 23 * 22, 0, emitterScene({ mouseTextColor: 200 }))[2]
  > tileEmission(4, 0, 23 * 22, 0, emitterScene({ mouseTextColor: 255 }))[2]);
assert(tileEmission(215, 0, 0).every(v => v > 0));
assert.deepEqual(tileEmission(215, 0, 36), [0, 0, 0]);
assert.deepEqual(tileEmission(739, 0, 0, 8), paintColor(8).slice(0, 3).map(v => v / 255));
assert.deepEqual(tileEmission(4, 0, 0, 8), tileEmission(4), '无 flag 的发光体仍用原发光色');
assert.deepEqual(wallEmission(175, false, 8), paintColor(8).slice(0, 3).map(v => v / 765));
assert.deepEqual(wallEmission(33, true), [0, 0, 0]);
assert.deepEqual(wallEmission(182), [0.24, 0.12, 0.089999996]);
const lava = [1, 0.5, 0.5];
mixLiquidLight(1, 1, emitterScene({ mouseTextColor: 270 }), lava);
assert.deepEqual(lava, [1, 0.33, 0.11000000000000001], '原版按未缩放阈值比较岩浆的三个通道');

// 扫过表内帧分支边界，防止生成代码遗漏 C# 类型、颜色运算及外部依赖。
const sampleScene = emitterScene({ dayTime: false, time: 41000, globalTimeWrappedHourly: 23.1, lightRandomSeed: 123, timeForVisualEffects: 300 });
let samples = 0;
for (const type of expected) {
  for (const fx of [0, 18, 44, 65, 66, 72, 144, 198, 216, 234, 252, 288, 306, 324, 432, 900, 1404, 1728]) {
    for (const fy of [0, 18, 21, 22, 35, 36, 54, 90, 117, 144, 176, 360, 473, 612, 896, 1080, 1462, 1640, 1837]) {
      const e = tileEmission(type, fx, fy, 19, sampleScene, 8, 17);
      assert.equal(e.length, 3);
      assert(e.every(Number.isFinite), [type, fx, fy, e].join('/'));
      samples++;
    }
  }
}
for (const wall of WALL_LIGHTED.keys()) if (WALL_LIGHTED[wall]) assert(wallEmission(wall).every(Number.isFinite));
console.log(`check-light-emitters OK: ${TILE_CASE_IDS.length} 方块 case，${WALL_LIGHTED.reduce((a, b) => a + b)} 墙 case，${samples} 个帧采样。`);

if (process.argv.length > 2) {
  const paths = process.argv.slice(2);
  assert.equal(paths.length, 2, '须同时传入 SourceMap 和 PixelArt_Large 存档');
  // 现有 debugLight 返回 RGBA8。仅在测试进程暴露同次计算的原始光场数组，不改变生产 API。
  const { registerHooks } = await import('node:module');
  const lightUrl = new URL('../client/src/world/light.js', import.meta.url);
  const hook = registerHooks({ load(url, context, next) {
    const result = next(url, context);
    if (url !== lightUrl.href) return result;
    const marker = 'return { canvas, rawCanvas, px: d,';
    const js = readFileSync(lightUrl, 'utf8');
    assert(js.includes(marker), 'debugLight 输出已变化，需核对探针');
    return { ...result, source: js.replace(marker, 'return { r, g, b, GH, MARGIN, canvas, rawCanvas, px: d,') };
  } });
  const { createTexRenderer } = await import('../client/src/world/tex.js');
  hook.deregister();
  const rows = [];
  for (const [file, name, cx, cy] of [[paths[0], 'SourceMap', 3378, 2269], [paths[1], 'PixelArt_Large', 5464, 2264]]) {
    const world = parseWorld(readFileSync(file));
    assert.equal(world.name, name);
    const tex = createTexRenderer(world);
    tex.setTime(22);
    tex.setLightMode('A');
    const w = 89, h = 49, x0 = cx - 44, y0 = cy - 24;
    const { r, g, b, GH, MARGIN, px } = tex.debugLight(x0, y0, w, h);
    const { flags, type } = world.tiles;
    let found = 0;
    for (let x = x0; x < x0 + w; x++) for (let y = y0; y < y0 + h; y++) {
      const k = x * world.h + y;
      if (!(flags[k] & F_ACTIVE) || type[k] !== 4 || world.frames.x[k] >= 66) continue;
      const i = (x - x0 + MARGIN) * GH + y - y0 + MARGIN, p = ((y - y0) * w + x - x0) * 4;
      const style = Math.trunc(world.frames.y[k] / 22);
      rows.push({ world: name, x, y, style, field: [r[i], g[i], b[i]].map(v => v.toFixed(6)).join('/'),
        rgb8: [...px.subarray(p, p + 3)].join('/') });
      if (name === 'SourceMap' && x === 3368 && y === 2263) {
        assert.equal(style, 7);
        assert(b[i] > r[i], '验收点的蓝通道应强于红通道');
      }
      found++;
    }
    assert(found >= 4, '验收窗口应包含多支点燃火把');
  }
  console.table(rows);
}
