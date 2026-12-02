// 用项目已有的离线 Canvas 和实际贴图检查两个液体通道及未打光的地形合成。
// node MapViewer/tools/check-liquid-behind.mjs [PixelArt_Large.wld 或 West.wld]
// 自定义存档坐标：<wld> <x> <y> <像素x> <像素y> <背水最大A> <普通最大A> <合成R,G,B,A>
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { F_ACTIVE, F_HALF, F_INACTIVE, F_LIQUID_SHIFT, parseWorld } from '../client/src/world/wld.js';
import { createLiveWorld } from '../client/src/world/live.js';
import { createTexRenderer } from '../client/src/world/tex.js';

const requireFromRender = createRequire(new URL('../node-render/package.json', import.meta.url));
const { createCanvas, Image } = requireFromRender('@napi-rs/canvas');
globalThis.document = { createElement: () => createCanvas(1, 1) };
globalThis.Image = class extends Image {
  set src(url) {
    const bytes = readFileSync(fileURLToPath(url));
    super.src = bytes;
  }
};

const TILE = 16, CHUNK = 64;
const rows = [];
function inspect(world) {
  const renderer = createTexRenderer(world);
  renderer.setLightMode('C');
  const chunks = new Map();
  return async (label, x, y, px, py, expectedBehind, expectedNormal, expectedColor, expectedOverlap) => {
    assert(x >= 0 && y >= 0 && x < world.w && y < world.h, '世界坐标超界');
    assert(px >= 0 && py >= 0 && px < TILE && py < TILE, '格内像素超界');
    const cx = Math.floor(x / CHUNK), cy = Math.floor(y / CHUNK), key = cx + ',' + cy;
    if (!chunks.has(key)) chunks.set(key, renderer.debugLiquidMasks(cx, cy));
    const masks = await chunks.get(key);
    const ix = (x - cx * CHUNK) * TILE, iy = (y - cy * CHUNK) * TILE;
    const { behind, normal, composite } = masks;
    const b = behind.getContext('2d').getImageData(ix, iy, TILE, TILE).data;
    const n = normal.getContext('2d').getImageData(ix, iy, TILE, TILE).data;
    const rgba = [...composite.getContext('2d').getImageData(ix + px, iy + py, 1, 1).data];
    let bMax = 0, nMax = 0, bCover = 0, nCover = 0, overlap = 0;
    for (let i = 3; i < b.length; i += 4) {
      bMax = Math.max(bMax, b[i]);
      nMax = Math.max(nMax, n[i]);
      if (b[i]) bCover++;
      if (n[i]) nCover++;
      if (b[i] && n[i]) overlap++;
    }
    rows.push({ case: label, cell: `${x},${y}`, pixel: `${px},${py}`,
      behind: `${bCover}/${bMax}`, normal: `${nCover}/${nMax}`, overlap, rgba: rgba.join(',') });
    const close = (value, expected) => expected === 0 ? value === 0 : Math.abs(value - expected) <= 2;
    assert(close(bMax, expectedBehind), `${label} 背水 alpha: ${bMax} ≠ ${expectedBehind}`);
    assert(close(nMax, expectedNormal), `${label} 普通 alpha: ${nMax} ≠ ${expectedNormal}`);
    assert(rgba.every((value, c) => close(value, expectedColor[c])), `${label} 合成 RGBA: ${rgba} ≠ ${expectedColor}`);
    if (expectedOverlap !== undefined) assert.equal(overlap, expectedOverlap, `${label} 两层重合像素`);
    return { b, n, rgba, bCover, nCover };
  };
}

const fixture = createLiveWorld({ w: 64, h: 64, surface: 24, rock: 48 });
function put(x, y, t, amount = 0, slope = 0, extra = 0) {
  const i = x * fixture.h + y;
  const { type, liquid, flags, slope: slopes, half } = fixture.tiles;
  type[i] = t;
  liquid[i] = amount;
  slopes[i] = slope;
  half[i] = Number(Boolean(extra & F_HALF));
  flags[i] = (t ? F_ACTIVE : 0) | extra | (amount ? 1 << F_LIQUID_SHIFT : 0);
}

put(8, 32, 19, 255, 2); put(8, 31, 0, 255);
fixture.tiles.frames.x[8 * fixture.h + 32] = 144;
fixture.tiles.frames.stored[8 * fixture.h + 32] = 1;
put(16, 32, 1, 255, 2); put(16, 31, 0, 255);
put(24, 32, 1, 255, 0, F_INACTIVE); put(24, 31, 0, 255);
put(32, 32, 1, 255, 0, F_HALF); put(32, 31, 0, 255); put(32, 33, 1);
put(40, 16, 1, 255, 2); put(40, 15, 0, 255);
put(48, 32, 1, 255, 3); put(49, 32, 19);
put(56, 32, 1, 255, 3); put(57, 32, 1);
put(16, 48, 546, 255, 2); put(16, 47, 0, 255);

const check = inspect(fixture);
await check('斜平台，普通层透画', 8, 32, 8, 4, 0, 153, [10, 62, 192, 153], 0);
await check('地下实心斜坡，连池使用 0.6', 16, 32, 8, 4, 153, 0, [10, 62, 192, 153], 0);
await check('制动关闭，普通层透画', 24, 32, 8, 4, 0, 153, [41, 79, 174, 209], 0);
const half = await check('有上方水的满水半砖，开口只合成一次', 32, 32, 8, 4, 153, 153, [10, 62, 192, 153], 0);
const k = (4 * TILE + 8) * 4 + 3;
assert.deepEqual([half.b[k], half.n[k], half.rgba[3]], [0, 153, 153], '半砖开口被普通层覆盖的像素不再叠背水');
await check('地表实心斜坡，接触水体统一为 0.6', 40, 16, 8, 4, 153, 0, [10, 62, 192, 153], 0);
await check('坡 3 右侧平台不算完整实心', 48, 32, 8, 8, 0, 0, [0, 0, 0, 0], 0);
await check('坡 3 右侧整砖可保留背水', 56, 32, 8, 8, 153, 0, [10, 62, 192, 153], 0);
// 两套图集的内部纹素相同。验证开口斜坡、半砖和普通满液的最终颜色一致。
const interior = await check('参照满格水体', 32, 31, 8, 4, 0, 153, [10, 62, 192, 153]);
assert.deepEqual(interior.rgba, half.rgba);
const special = await check('546 使用自身液量而非上方分支', 16, 48, 8, 8, 153, 0, [149, 132, 117, 255], 0);
assert.equal(special.b[(14 * TILE + 1) * 4 + 3], 153, '546 的背水延至普通上邻分支以下');

const [file, ...args] = process.argv.slice(2);
if (file) {
  const world = parseWorld(readFileSync(file));
  const checkFile = inspect(world);
  if (args.length) {
    assert.equal(args.length, 7, '须传 x y 像素x 像素y 背水最大A 普通最大A 合成R,G,B,A');
    const coordsAndAlpha = args.slice(0, 6).map(Number);
    const color = args[6].split(',').map(Number);
    assert.equal(color.length, 4, '合成色必须有 4 个通道');
    assert([...coordsAndAlpha, ...color].every(Number.isInteger), '坐标和颜色须为整数');
    await checkFile(world.name, ...coordsAndAlpha, color);
  } else if (world.name === 'PixelArt_Large') {
    const index = 364 * world.h + 879;
    assert.equal(world.tiles.type[index], 19);
    assert.equal(world.tiles.slope[index], 2);
    assert.equal(world.tiles.liquid[index], 255);
    const above = await checkFile('实景空格水体', 364, 878, 1, 1, 0, 153, [16, 44, 120, 255], 0);
    const platform = await checkFile('实景斜平台开口满水', 364, 879, 1, 1, 0, 153, [16, 44, 120, 255], 0);
    await checkFile('实景同格保留阶梯图案', 364, 879, 8, 8, 0, 153, [22, 49, 123, 255], 0);
    assert.deepEqual(platform.n, above.n, '斜平台和上方格应取得相同的普通液体贴图像素');
    assert(platform.n.every((value, i) => i % 4 !== 3 || value === 153), '满水普通层应覆盖全部 256 像素');
  } else {
    assert.equal(world.name, 'SourceMap', '其他存档请提供坐标和预期');
    const index = 2063 * world.h + 786;
    assert.equal(world.tiles.type[index], 19);
    assert.equal(world.tiles.slope[index], 1);
    assert.equal(world.tiles.liquid[index], 255);
    const platform = await checkFile('SourceMap 斜平台', 2063, 786, 1, 1, 0, 153, [26, 47, 125, 255], 0);
    const below = await checkFile('SourceMap 斜平台下方', 2063, 787, 1, 1, 0, 153, [19, 55, 121, 255], 0);
    assert.deepEqual([platform.bCover, platform.nCover, below.bCover, below.nCover], [0, 256, 0, 256]);
    assert.deepEqual(platform.n, below.n, '平台和下方空格的普通液体像素一致');
    const left = await checkFile('地表池左草坡', 1991, 440, 1, 1, 153, 0, [12, 34, 2, 255], 0);
    const right = await checkFile('地表池右草坡', 1998, 440, 1, 1, 153, 0, [10, 62, 192, 153], 0);
    // TileBatch.cs:199 PointClamp：原源框保留 16 行，末行补出 16 个背水像素。
    assert.deepEqual([left.bCover, right.bCover], [124, 124], '池边两块实心草坡的背水应保留源框底部');
    await checkFile('地表池右半砖，保留液面高光', 2003, 439, 1, 1, 153, 0, [147, 177, 253, 153], 0);
  }
}
console.log('behind / normal: 非透明像素数 / 最大 alpha');
console.table(rows);
console.log(`liquid-behind OK: ${rows.length} cases (actual textures, light=C).`);
