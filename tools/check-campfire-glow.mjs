import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createLiveWorld } from '../client/src/world/live.js';
import { campfireGlowFrame, campfireGlowTint, tileAnimationSource } from '../client/src/world/tile-anim.js';
import { parseWorld } from '../client/src/world/wld.js';
import { atlas, installCanvas, pairedTiming, put, rig } from './tile-animation-test-utils.mjs';

const [assets, save, pngPrefix] = process.argv.slice(2);
installCanvas(assets, {
  'flames/15.png': atlas(864, 324, g => {
    for (let row = 0; row < 8; row++) for (let fy of [0, 18]) {
      g.fillStyle = 'rgba(' + (40 + row * 22) + ',30,72,0.6)';
      g.fillRect(0, row * 36 + fy, 864, 16);
    }
  }),
});
assert.deepEqual(campfireGlowTint(0, 0), [255, 255, 255, 0]);
assert.deepEqual(campfireGlowTint(5, 1), [255, 128, 0, 0]);
assert.deepEqual(campfireGlowTint(5, 7), [0, 128, 255, 0]);
assert.deepEqual(campfireGlowTint(14, 0), [50, 50, 100, 20]);
assert.deepEqual(campfireGlowTint(15, 0), [255, 255, 255, 200]);
for (const style of [0, 5, 14, 15]) for (let y = 0; y < 2; y++) for (let x = 0; x < 3; x++) {
  const fx = style * 54 + x * 18, fy = y * 18;
  const base = tileAnimationSource(215, fx, fy);
  assert.deepEqual([base.top, base.height], [2, 16]);
  for (let frame = 0; frame <= 8; frame++) {
    const f = campfireGlowFrame(fx, fy, frame * 4);
    assert.deepEqual([f.sx, f.sy], base.frames.slice((frame % 8) * 2, (frame % 8) * 2 + 2));
  }
}
assert.equal(campfireGlowFrame(0, 36, 0), null);
assert.equal(campfireGlowFrame(864, 0, 0), null);

const world = createLiveWorld({ w: 64, h: 64, surface: 25, rock: 38 });
for (const [x0, y0, style, unlit] of [[6, 7, 0, 0], [14, 7, 5, 0], [18, 7, 14, 0], [18, 13, 15, 0], [6, 13, 0, 36]]) {
  for (let x = 0; x < 3; x++) for (let y = 0; y < 2; y++) put(world, x0 + x, y0 + y, 215, 54 * style + x * 18, unlit + y * 18);
}
for (let x = 5; x < 11; x++) for (let y = 8; y < 10; y++) {
  const i = x * world.h + y;
  world.tiles.flags[i] |= 16;
  world.tiles.liquid[i] = 255;
}
const cam = { x: 4, y: 4, z: 16 }, on = rig(world, cam, { dust: true, light: 'B' }), off = rig(world, cam, { enabled: false, light: 'B' });
await on.warm();
await off.warm();
const calls = [];
const drawImage = on.g.drawImage.bind(on.g);
on.g.drawImage = (img, ...args) => {
  if (img.__key === 'flames/15') calls.push(['glow', args[0], args[1], on.g.globalCompositeOperation]);
  else if (args.length === 4) calls.push([img.width === 8 ? 'dust' : 'liquid']);
  else if (args.length === 8 && img.width === 128 && img.height === 16) calls.push(['base', args[0] / 16]);
  else if (args.length === 8 && img.width === 16 && img.height === 128) calls.push([on.g.globalCompositeOperation === 'lighter' ? 'specialGlow' : 'attenuation']);
  drawImage(img, ...args);
};
on.draw(200);
const first = on.pixels(), outside = on.pixels(320, 0, 16, 240);
const firstGlow = calls.findIndex(c => c[0] === 'glow');
assert.ok(firstGlow > calls.findLastIndex(c => c[0] === 'base'));
assert.ok(calls.findIndex(c => c[0] === 'liquid') > calls.findLastIndex(c => c[0] === 'specialGlow'));
assert.ok(calls.findIndex(c => c[0] === 'dust') > calls.findLastIndex(c => c[0] === 'liquid'), JSON.stringify(calls));
assert.ok(calls.some(c => c[0] === 'attenuation'));
assert.ok(calls.filter(c => c[0] === 'base').every(c => c[1] === 3));
assert.deepEqual(calls.filter(c => c[0] === 'glow'), [
  ['glow', 0, 108, 'lighter'], ['glow', 0, 126, 'lighter'],
  ['glow', 18, 108, 'lighter'], ['glow', 18, 126, 'lighter'],
  ['glow', 36, 108, 'lighter'], ['glow', 36, 126, 'lighter'],
]);
on.g.drawImage = drawImage;
on.draw(400);
assert.notDeepEqual(on.pixels(), first);
assert.deepEqual(on.pixels(320, 0, 16, 240), outside, '视口外没有辉光或粒子');
off.draw(200);
const still = off.pixels();
off.draw(400);
assert.deepEqual(off.pixels(), still);

if (save) {
  const live = parseWorld(readFileSync(save)), x = 1672, y = 1527;
  const i = x * live.h + y;
  assert.equal(live.tiles.type[i], 215, save + ' (1672,1527)');
  assert.ok(live.frames.y[i] < 36);
  const real = rig(live, { x: 1666, y: 1520, z: 16 }, { light: 'B' });
  await real.warm();
  real.draw(0);
  const pixels = real.pixels();
  if (pngPrefix) writeFileSync(pngPrefix + '-000.png', real.g.canvas.toBuffer('image/png'));
  real.draw(200);
  if (pngPrefix) writeFileSync(pngPrefix + '-200.png', real.g.canvas.toBuffer('image/png'));
  assert.notDeepEqual(real.pixels(), pixels);
}
console.log('check-campfire-glow OK: 216 个源框、四色样式、熄灭无辉光、分批混合、液体和 dust 顺序、开关与裁剪；'
  + pairedTiming(on, off) + (save ? '；Builder’s Workshop (1672,1527)' : ''));
