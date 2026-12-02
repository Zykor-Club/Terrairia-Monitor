// 用法：node tools/check-tree-brightness.mjs [West.wld] [截图目录] [旧版 tex 模块]
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createLiveWorld } from '../client/src/world/live.js';
import { applyLavaBurn, parseWorld } from '../client/src/world/wld.js';
import { collectTreeDraws } from '../client/src/world/trees.js';
import { createTexRenderer } from '../client/src/world/tex.js';

const require = createRequire(new URL('../node-render/package.json', import.meta.url));
const { createCanvas, Image, loadImage } = require('@napi-rs/canvas');
globalThis.Image = class extends Image {
  set src(url) {
    try { super.src = readFileSync(new URL(url)); }
    catch (error) { queueMicrotask(() => this.onerror?.(error)); }
  }
};

let unexpectedFilters = 0;
function watchFilter(ctx) {
  const filter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(ctx), 'filter');
  assert(filter?.set, 'Canvas2D 环境必须提供真正的 filter 属性');
  Object.defineProperty(ctx, 'filter', {
    get() { return filter.get.call(this); },
    set(value) {
      unexpectedFilters++;
      filter.set.call(this, value);
    },
  });
  return ctx;
}
globalThis.document = {
  createElement: () => {
    const c = createCanvas(1, 1);
    const getContext = c.getContext.bind(c);
    let watched;
    c.getContext = (...args) => watched ??= watchFilter(getContext(...args));
    return c;
  },
};

const fixture = createLiveWorld({ w: 32, h: 32, surface: 12, rock: 20 });
const tex = createTexRenderer(fixture);
const img = await loadImage(readFileSync(new URL('../client/assets/treetops/13.png', import.meta.url)));
img.__key = 'treetops/13';
const sw = 116, sh = 96;
const tree = (b, paint = 0, index = 13, style = 0) => tex.debugTreeSprite(img, 0, 0, sw, sh, b, paint, index, style);
function compare(a, b) {
  assert.equal(a.length, b.length);
  let max = 0;
  for (let i = 0; i < a.length; i++) max = Math.max(max, Math.abs(a[i] - b[i]));
  return max;
}
function treePixels(sprite, { b = null, solid = true } = {}) {
  const g = createCanvas(sw, sh).getContext('2d');
  if (solid) {
    g.fillStyle = '#292132';
    g.fillRect(0, 0, sw, sh);
  }
  if (b !== null && b < 0.999) g.filter = 'brightness(' + b.toFixed(3) + ')';
  g.drawImage(sprite, 0, 0, sw, sh, 0, 0, sw, sh);
  return g.getImageData(0, 0, sw, sh).data;
}

const lower = tree(0.4), upper = tree(0.40625);
assert.strictEqual(lower, upper, '0.4 与 0.40625 应命中同一桶');
const adjacent = compare(treePixels(lower), treePixels(upper));
assert(adjacent <= 2, '0.4 与 0.40625 每通道最大差超过 2');
assert.strictEqual(tree(0.499), tree(16 / 32), '0.499 应选择 16/32');
assert.notStrictEqual(tree(0.484), tree(0.499), '低于 15.5/32 应选择 15/32');
assert.strictEqual(tree(0.999), img, '满亮度走原图');
assert.strictEqual(tree(1.25), img, '亮度 clamp 到 1');
assert.strictEqual(tree(-1), tree(0), '亮度 clamp 到 0');

assert.notStrictEqual(tree(0.4, 1), tree(0.4, 2), '不同油漆不能共用成品');
assert.notStrictEqual(tree(0.4, 1, 15, 0), tree(0.4, 1, 15, 1), '涂漆群系参数必须参与成品缓存键');
assert.notStrictEqual(tree(0.4, 1, 15, 0), tree(0.4, 1, 21, 0), '涂漆贴图参数必须参与成品缓存键');
assert.notStrictEqual(lower, tex.debugTreeSprite(img, 118, 0, sw, sh, 0.4, 0, 13), '源矩形起点必须参与缓存键');
assert.notStrictEqual(tree(0.4, 1), tex.debugTreeSprite(img, 0, 0, 80, sh, 0.4, 1, 13), '源矩形尺寸必须参与缓存键');
const otherSheet = await loadImage(readFileSync(new URL('../client/assets/treetops/13.png', import.meta.url)));
otherSheet.__key = 'treetops/test-other';
assert.notStrictEqual(lower, tex.debugTreeSprite(otherSheet, 0, 0, sw, sh, 0.4, 0, 13), '贴图身份必须参与缓存键');
const original = treePixels(img, { solid: false });
const dimmed = treePixels(lower, { solid: false });
for (let i = 3; i < original.length; i += 4) assert.equal(dimmed[i], original[i], '预烘必须保留原 alpha');

let legacyMax = 0;
for (const b of [0, 0.125, 0.25, 0.4, 0.40625, 0.499, 0.625, 0.75, 0.875, 0.999]) {
  for (const paint of [0, 2, 29]) {
    const old = treePixels(tree(1, paint), { b });
    const current = treePixels(tree(b, paint));
    const delta = compare(old, current);
    assert(delta <= 3, '与旧式滤镜的每通道差超过 3，b=' + b + ' paint=' + paint + ' delta=' + delta);
    legacyMax = Math.max(legacyMax, delta);
  }
}
const eviction = createTexRenderer(fixture);
const item = x => eviction.debugTreeSprite(img, x, 0, 1, 1, 0.4, 0, 13);
const first = item(0), second = item(1);
for (let x = 2; x < 256; x++) item(x);
assert.strictEqual(item(0), first, '缓存命中时移到最近使用');
item(256);
assert.notStrictEqual(item(1), second, '缓存超过 256 项时淘汰最旧项');
assert.strictEqual(item(0), first, '缓存保留刚命中的条目');
assert.equal(unexpectedFilters, 0, '缓存构建不得设置 filter');
console.log('tree-brightness pixels OK: 0.4/0.40625 max=' + adjacent + ', b=0.499→16/32, old-filter max=' + legacyMax + '/255, alpha and paint key OK.');

function median(samples) {
  return [...samples].sort((a, b) => a - b)[Math.floor(samples.length / 2)];
}
function perf(useLegacy, n = 200) {
  const g = createCanvas(1440, 900).getContext('2d');
  const image = useLegacy ? img : lower;
  const start = performance.now();
  for (let i = 0; i < n; i++) {
    const x = (i * 73) % (1440 - sw), y = (i * 37) % (900 - sh);
    if (useLegacy) g.filter = 'brightness(0.400)';
    if (useLegacy) g.drawImage(image, 0, 0, sw, sh, x, y, sw, sh);
    else g.drawImage(tree(0.4), x, y);
    if (useLegacy) g.filter = 'none';
  }
  g.getImageData(0, 0, 1, 1);
  return performance.now() - start;
}
perf(false, 20);
perf(true, 20);
const fastSamples = [], slowSamples = [];
for (let i = 0; i < 6; i++) {
  for (const legacy of (i % 2 ? [true, false] : [false, true])) {
    (legacy ? slowSamples : fastSamples).push(perf(legacy));
  }
}
const fast = median(fastSamples), slow = median(slowSamples);
assert(fast < 30, '预烘 200 次绘制超出预算：cache=' + fast.toFixed(2) + 'ms filter=' + slow.toFixed(2) + 'ms');
console.log('tree-brightness 200 draws: cache=' + fast.toFixed(2) + ' ms, filter=' + slow.toFixed(2) +
  ' ms, speedup=' + (slow / fast).toFixed(2) + '× (Node Canvas).');

const file = process.argv[2] ?? join(homedir(), 'Documents/My Games/Terraria/Worlds/West.wld');
const out = process.argv[3];
const legacy = process.argv[4] ? (await import(pathToFileURL(resolve(process.argv[4])))).createTexRenderer : null;
const world = parseWorld(readFileSync(file));
assert.equal(world.name, 'SourceMap');
applyLavaBurn(world);

function treeScan(cam, viewW, viewH) {
  const x0 = Math.max(0, Math.floor(cam.x) - 10), y0 = Math.max(0, Math.floor(cam.y) - 12);
  const w = Math.min(world.w - x0, Math.ceil(viewW / cam.z) + 20);
  const h = Math.min(world.h - y0, Math.ceil(viewH / cam.z) + 26);
  return () => collectTreeDraws(world, x0, y0, w, h);
}
function viewport(y, z, w, h) {
  return { x: 1200 - w / (2 * z), y: y - h / (2 * z), z };
}

for (const y of [1500, 434]) for (const z of [5.6, 3]) {
  const scan = treeScan(viewport(y, z, 1440, 900), 1440, 900);
  for (let i = 0; i < 25; i++) scan();
  const samples = Array.from({ length: 5 }, () => {
    const t = performance.now();
    for (let i = 0; i < 100; i++) scan();
    return (performance.now() - t) / 100;
  });
  console.log('collectTreeDraws 1440×900 (1200,' + y + ') z=' + z + ': ' +
    scan().length + ' sprites, ' + median(samples).toFixed(3) + ' ms/scan.');
}

async function scene(makeRenderer, y, z, checkFilter, hour = 12) {
  // 960×600 可让 z=3 的机位在生产路径内建满块。
  const w = 960, h = 600, cam = viewport(y, z, w, h);
  const c = createCanvas(w, h);
  const plain = c.getContext('2d');
  const g = checkFilter ? watchFilter(plain) : plain;
  const renderer = makeRenderer(world);
  renderer.setLightMode('B');
  renderer.setTime(hour);
  const drawImage = g.drawImage.bind(g);
  let countingTrees = false, pieces = 0, useFilterReference = false;
  g.drawImage = (image, ...args) => {
    if (countingTrees) {
      pieces++;
      if (useFilterReference && g.filter !== 'none') {
        // Node Canvas 的旧滤镜在缩放时会改变部分轮廓像素的采样。
        // 先把原亮度滤镜烘到源尺寸，再用相同目的矩形检查颜色。
        const cropped = args.length === 8;
        const [sx, sy, sw, sh] = cropped ? args : [0, 0, image.width, image.height];
        const dest = cropped ? args.slice(4) : args;
        const sample = createCanvas(sw, sh);
        const ref = sample.getContext('2d');
        const filter = g.filter;
        ref.filter = filter;
        ref.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh);
        g.filter = 'none';
        drawImage(sample, ...dest);
        g.filter = filter;
        return;
      }
    }
    return drawImage(image, ...args);
  };
  const draw = () => {
    pieces = 0;
    g.resetTransform();
    g.fillStyle = '#263040';
    g.fillRect(0, 0, w, h);
    g.setTransform(z, 0, 0, z, -cam.x * z, -cam.y * z);
    g.imageSmoothingEnabled = false;
    renderer.drawWorld(g, cam, w, h, null, 0);
    countingTrees = true;
    renderer.drawTrees(g, cam, w, h);
    countingTrees = false;
  };
  const expected = treeScan(cam, w, h)().length;
  await new Promise((ok, fail) => {
    const timer = setTimeout(() => fail(Error('树冠机位加载超时 (1200,' + y + ') z=' + z + ' pieces=' + pieces + '/' + expected)), 20000);
    const tick = () => {
      draw();
      const coverage = renderer.coverage(cam, w, h);
      if (coverage.missing || pieces !== expected) return;
      renderer.onBuilt(null);
      clearTimeout(timer);
      ok();
    };
    renderer.onBuilt(tick);
    tick();
  });
  assert.equal(renderer.stats().failed, 0, '真实机位不能缺贴图');
  const pixels = g.getImageData(0, 0, w, h).data;
  let reference = null;
  if (!checkFilter && hour === 22) {
    useFilterReference = true;
    draw();
    reference = g.getImageData(0, 0, w, h).data;
  }
  return { pieces, canvas: c, pixels, reference };
}

if (out) mkdirSync(out, { recursive: true });
for (const [y, z, hour] of [[1500, 5.6, 12], [1500, 3, 12], [434, 5.6, 12], [434, 3, 12], [434, 5.6, 22]]) {
  const before = legacy ? await scene(legacy, y, z, false, hour) : null;
  unexpectedFilters = 0;
  const after = await scene(createTexRenderer, y, z, true, hour);
  assert.equal(unexpectedFilters, 0, 'drawTrees 与预烘路径不得设置 filter，机位 (1200,' + y + ') z=' + z);
  assert(y === 1500 ? after.pieces === 0 : after.pieces > 0, '机位树冠覆盖异常 (1200,' + y + ') z=' + z);
  const delta = before ? compare(before.reference ?? before.pixels, after.pixels) : null;
  if (before) assert(delta <= 3, '机位 (1200,' + y + ') z=' + z + ' 与旧式滤镜每通道最大差 ' + delta);
  if (out) {
    const name = 'tree-' + y + '-z' + z + (hour === 22 ? '-night' : '');
    if (before) writeFileSync(join(out, name + '-before.png'), before.canvas.toBuffer('image/png'));
    writeFileSync(join(out, name + '-after.png'), after.canvas.toBuffer('image/png'));
  }
  console.log('SourceMap (1200,' + y + ') z=' + z + ' hour=' + hour + ': ' + after.pieces + ' sprites, filter set=0' +
    (delta === null ? '' : ', old/new max=' + delta + '/255' + (before.reference ? ' (native filter reference)' : '')) + '.');
}
