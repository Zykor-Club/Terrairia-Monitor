import assert from 'node:assert/strict';
import { createLiveWorld } from '../client/src/world/live.js';
import { tileWindKind, tileWindOffsets } from '../client/src/world/tile-anim.js';
import { installCanvas, pairedTiming, put, rig } from './tile-animation-test-utils.mjs';

installCanvas();
for (const t of [3, 73, 83]) assert.equal(tileWindKind(t, 45, 90, 0, 0), 1);
for (const t of [52, 62, 636]) assert.equal(tileWindKind(t, 45, 90, 150, 0), 2);
for (const p of [[3, 90, 90, 0, 0], [3, 45, 90, 1, 0], [3, 45, 90, 0, 255], [519, 45, 90, 0, 0]]) {
  assert.equal(tileWindKind(...p), 0);
}
for (const tick of [0, 12, 24, 240]) {
  const a = tileWindOffsets(1, 7, 64, 0, false, tick);
  assert.deepEqual(a, tileWindOffsets(1, 7, 64, 0, false, tick + 1));
  assert.notDeepEqual(a, tileWindOffsets(1, 8, 64, 0, false, tick));
  assert.equal(a[1], 0);
  assert.ok(Math.abs(a[0]) <= 1.6);
  for (let d = 0; d < 8; d++) {
    const [, bottom] = tileWindOffsets(2, 9, 62 + d, d, false, tick);
    const [top] = tileWindOffsets(2, 9, 63 + d, d + 1, false, tick);
    assert.equal(bottom, top, '藤段共享端点 ' + JSON.stringify({ x: 9, y: 62 + d, tick }));
    assert.ok(Math.abs(bottom) <= 2.32);
  }
  assert.equal(tileWindOffsets(2, 9, 78, 4, true, tick)[1], 0);
}
const world = createLiveWorld({ w: 64, h: 128, surface: 91, rock: 106 });
for (let x = 6; x <= 22; x++) {
  put(world, x, 60, 3, 0, 0);
  put(world, x, 61, 2, 0, 0);
}
for (let y = 62; y <= 67; y++) put(world, 10, y, 52, 0, 0);
put(world, 14, 64, 73, 0, 0);
const sheltered = put(world, 18, 64, 3, 0, 0);
world.tiles.wall[sheltered] = 1;
const cam = { x: 4, y: 56, z: 16 }, on = rig(world, cam, { w: 300 }), off = rig(world, cam, { enabled: false, w: 300 });
await on.warm();
await off.warm();
for (const [r, enabled] of [[on, true], [off, false]]) {
  r.draw(0);
  const first = r.pixels(), outside = r.pixels(300, 0, 16, 240), indoors = r.pixels(216, 128, 23, 16);
  r.draw(200);
  assert.equal(r.pixels().equals(first), !enabled, '草花与跨块藤动画 ' + JSON.stringify(cam));
  assert.deepEqual(r.pixels(300, 0, 16, 240), outside);
  assert.deepEqual(r.pixels(216, 128, 23, 16), indoors, '封闭墙内的草保持静止');
  r.draw(0);
  assert.deepEqual(r.pixels(), first, '同坐标同一时刻画面可复现');
}
assert.equal(on.tex.needsTileAnimFrame(cam, 300, 224, 1), true);
assert.equal(on.tex.needsTileAnimFrame(cam, 300, 224, 18), false);
assert.equal(on.tex.needsTileAnimFrame(cam, 300, 224, 36), true);
console.log('check-tile-wind OK: 草根、遮挡、地表、跨块藤段端点、确定性、开关、裁剪、30 Hz；' + pairedTiming(on, off));
