import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// node tools/check-tree-seam.mjs [MapViewer 根目录] [West.wld] [PNG 输出目录]
const root = resolve(process.argv[2] ?? fileURLToPath(new URL('../', import.meta.url)));
const worldPath = process.argv[3] ?? join(homedir(), 'Documents/My Games/Terraria/Worlds/West.wld');
const out = process.argv[4];
const at = file => pathToFileURL(join(root, file));
const { foliageAt, collectTreeDraws, treeBiomeAt } = await import(at('client/src/world/trees.js'));
const { F_ACTIVE, parseWorld } = await import(at('client/src/world/wld.js'));
const { createTexRenderer } = await import(at('client/src/world/tex.js'));
const { createCanvas, Image, loadImage } = createRequire(at('node-render/package.json'))('@napi-rs/canvas');
globalThis.document = { createElement: () => createCanvas(1, 1) };
globalThis.Image = class extends Image {
  set src(url) {
    try { super.src = readFileSync(new URL(url)); }
    catch (err) { queueMicrotask(() => this.onerror?.(err)); }
  }
};

function shape(ground, variant, surface) {
  const w = 8, h = 12, x = 4, y = 3;
  const type = new Uint16Array(w * h), flags = new Uint8Array(w * h);
  for (const [gx, gy, id] of [[3, 3, 5], [4, 3, 5], [5, 3, 5], [4, 4, 5], [4, 5, ground], [3, 4, ground], [5, 4, ground]]) {
    type[gx * h + gy] = id;
    flags[gx * h + gy] = F_ACTIVE;
  }
  const frames = { x: new Int16Array(w * h), y: new Int16Array(w * h) };
  for (const [gx, fx] of [[3, 44], [4, 22], [5, 66]]) {
    frames.x[gx * h + y] = fx;
    frames.y[gx * h + y] = 220;
  }
  return { w, h, worldSurface: surface, tiles: { type, flags }, frames, treeX: [5, 6, 7], treeTops: [variant] };
}
for (const [ground, variant, surface, style, sw, sh] of [[2, 3, 6, 8, 80, 80], [2, 5, 6, 10, 80, 80], [60, 0, 4, 13, 116, 96], [109, 0, 6, 3, 80, 140]]) {
  const world = shape(ground, variant, surface);
  const frameAdd = style === 3 ? 3 : 0;
  assert.deepEqual(foliageAt(world, 4, 3, 0), { style, w: sw, h: sh, frameAdd }, 'foliageAt (4,3), ground=' + ground);
  const d = collectTreeDraws(world, 2, 1, 6, 7).find(f => f.kind === 'top');
  assert.deepEqual([d.ax, d.ay, d.frame], [40, 48, 1 + frameAdd], '树高/帧增量不得改变 (4,3) 的锚点');
}
const offsets = shape(2, 3, 6);
offsets.treeX = [3, 6, 7];
offsets.treeTops[1] = 5;
assert.equal(foliageAt(offsets, 3, 3, +1).style, 10, '左枝 (3,3) 的 +1 只参与森林样式选择');
const branches = collectTreeDraws(offsets, 2, 1, 6, 7);
assert.deepEqual(branches.filter(d => d.kind !== 'top').map(d => [d.ax, d.ay]), [[32, 44], [48, 50]], '左右枝保留各自原版锚点');

async function asset(name) {
  const img = await loadImage(readFileSync(at('client/assets/' + name + '.png')));
  const ctx = createCanvas(img.width, img.height).getContext('2d');
  ctx.drawImage(img, 0, 0);
  return ctx;
}
for (const [style, sw, sh] of [[8, 80, 80], [10, 80, 80], [13, 116, 96]]) {
  const g = await asset('treetops/' + style);
  assert.deepEqual([g.canvas.width, g.canvas.height], [3 * (sw + 2), sh + 2]);
  for (let frame = 0; frame < 3; frame++) {
    const px = g.getImageData(frame * (sw + 2) + sw / 2 - 2, sh - 1, 4, 1).data;
    assert.deepEqual([px[3], px[7], px[11], px[15]], [255, 255, 255, 255], '树冠样式 ' + style + ' 帧 ' + frame + ' 的中心底行');
  }
}

const world = parseWorld(readFileSync(worldPath));
assert.equal(world.name, 'SourceMap');
const targets = [[1179, 438, 2], [1201, 426, 1]];
const trunk = await asset('tiles/5');
for (const [x, y, frame] of targets) {
  const d = collectTreeDraws(world, x, y, 1, 1).find(o => o.kind === 'top' && o.ax === 8 && o.ay === 16);
  assert.deepEqual([d?.style, d?.frame, d?.w, d?.h], [8, frame, 80, 80], 'SourceMap 树冠 (' + x + ',' + y + ')');
  const i = x * world.h + y + 1;
  const fx = world.frames.x[i], fy = world.frames.y[i];
  const sx = fx + 176 * (treeBiomeAt(world, x, y + 1, fx, fy) + 1);
  const px = trunk.getImageData(sx + 8, fy, 4, 1).data;
  assert.deepEqual([px[3], px[7], px[11], px[15]], [255, 255, 255, 255], 'SourceMap 树干顶行 (' + x + ',' + (y + 1) + ')');
}
const tex = createTexRenderer(world);
tex.setLightMode('C');
const W = 336, H = 200, z = 5.6;
const cam = { x: 1190 - W / 2 / z, y: 434 - H / 2 / z, z };
const c = createCanvas(W, H), g = c.getContext('2d');
const original = g.drawImage.bind(g);
const treeRects = new Map();
let legacy = false;
g.drawImage = (...args) => {
  const [img, sx, , , , dx, dy, dw, dh] = args;
  if (img.__key === 'treetops/8' && args.length === 9) {
    const tree = targets.find(([x, y, frame]) => frame * 82 === sx && Math.abs(x + .5 - dx - dw / 2) < .4 && Math.abs(y + 1 - dy - dh) < .4);
    if (tree) {
      const [x, y] = tree;
      treeRects.set(x, [dx + dw / 2, dy + dh]);
      if (legacy) { args[5] = x + .5 - dw / 2; args[6] = y + 1 - dh; }
    }
  }
  return original(...args);
};
function draw(old) {
  legacy = old;
  treeRects.clear();
  g.resetTransform();
  g.fillStyle = '#ff00ff';
  g.fillRect(0, 0, W, H);
  g.setTransform(z, 0, 0, z, -cam.x * z, -cam.y * z);
  g.imageSmoothingEnabled = false;
  tex.drawWorld(g, cam, W, H, null);
  tex.drawTrees(g, cam, W, H);
}
await new Promise((ok, fail) => {
  const timeout = setTimeout(() => fail(new Error('SourceMap 树机位加载超时 (1190,434)')), 12000);
  const tick = () => {
    draw(false);
    if (tex.coverage(cam, W, H).missing || treeRects.size !== targets.length) return;
    tex.onBuilt(null);
    clearTimeout(timeout);
    ok();
  };
  tex.onBuilt(tick);
  tick();
});
const xStart = cam.x, yStart = cam.y;
let before = 0, after = 0, proof = null;
const mask = () => targets.reduce((total, [x]) => {
  const [ax, ay] = treeRects.get(x);
  const px = Math.round((ax - cam.x) * z), py = Math.round((ay - cam.y) * z);
  const rgb = g.getImageData(px - 1, py - 2, 3, 5).data;
  for (let i = 0; i < rgb.length; i += 4) if (rgb[i] === 255 && rgb[i + 1] === 0 && rgb[i + 2] === 255) total++;
  return total;
}, 0);
for (let phase = 0; phase < 20; phase++) {
  cam.x = xStart + ((phase * 7) % 20) / 20 / z;
  cam.y = yStart + phase / 20 / z;
  draw(true);
  const count = mask();
  before += count;
  const old = out && count > 0 && !proof ? c.toBuffer('image/png') : null;
  draw(false);
  for (const [x, y] of targets) {
    const [cx, cy] = [Math.floor(x / 64) * 64, Math.floor((y + 1) / 64) * 64];
    const scale = g.getTransform().a;
    const snap = (v, origin, a) => origin + (Math.floor((a - origin) * scale) +
      ((Math.ceil((a + 64 - origin) * scale) + 1) - Math.floor((a - origin) * scale)) * (v - a) / 64) / scale;
    const [ax, ay] = treeRects.get(x);
    assert(Math.abs(ax - snap(x + .5, cam.x, cx)) < 1e-9 && Math.abs(ay - snap(y + 1, cam.y, cy)) < 1e-9,
      'drawTrees 设备位置 (' + x + ',' + y + ') phase=' + phase);
  }
  const n = mask();
  assert.equal(n, 0, 'SourceMap (1179,438)/(1201,426) phase=' + phase + ' 有接缝');
  after += n;
  if (old) proof = [old, c.toBuffer('image/png')];
}
assert(before > 0, '旧锚点基线应在相同机位复现底色');
if (out && proof) {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'tree-old-anchor.png'), proof[0]);
  writeFileSync(join(out, 'tree-current-anchor.png'), proof[1]);
}
console.log('tree-seam OK: styles 8/10/13, 2 trees × 20 subpixel phases, legacy=' + before + ', current=' + after + ' background pixels.');
