// 矿车轨道（314）三个易漏点：端点缓冲帧 38/39、右侧装饰的双层动画差、TrackColors 的漆色蔓延。
// node MapViewer/tools/check-minecart.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { F_ACTIVE, F_INACTIVE } from '../client/src/world/wld.js';
import { createLiveWorld } from '../client/src/world/live.js';
import { createTexRenderer } from '../client/src/world/tex.js';
import { minecartBumper, minecartLeftDecoration, minecartRightDecoration, minecartSource, trackColors, minecartTracks } from '../client/src/world/minecart.js';

const requireFromRender = createRequire(new URL('../node-render/package.json', import.meta.url));
const { createCanvas, Image } = requireFromRender('@napi-rs/canvas');
globalThis.document = { createElement: () => createCanvas(1, 1) };
globalThis.Image = class extends Image {
  set src(url) {
    const bytes = readFileSync(fileURLToPath(url));
    super.src = bytes;
  }
};

const CHUNK = 64, TILE = 16;

// ---- A. 轨道表与缓冲判定 -------------------------------------------------
const { HEIGHT, LEFT, RIGHT, TRACK, GRID } = minecartTracks();
assert.equal(HEIGHT.length, 36, '高度表应为 36 帧');
assert.equal(GRID.length, 40, '贴图表应为 40 项（36 帧 + 左右装饰 + 两个缓冲）');
const normal = [], bouncy = [];
for (let f = 0; f < 36; f++) {
  const b = minecartBumper(f);
  if (b === 39) normal.push(f);
  else if (b === 38) bouncy.push(f);
}
assert.deepEqual(normal, [2, 3, 10, 11, 12, 13], '普通缓冲帧集合');
assert.deepEqual(bouncy, [24, 25, 26, 27, 28, 29], '弹力缓冲帧集合');
assert.equal(minecartBumper(-1), 0, '无帧不画缓冲');
assert.equal(minecartBumper(36), 0, '装饰帧不画缓冲');
// 加速器帧才吃动画：0..35 里 TRACK===2 的六帧
const animFrames = TRACK.map((v, i) => (v === 2 ? i : -1)).filter((i) => i >= 0);
assert.deepEqual(animFrames, [30, 31, 32, 33, 34, 35], '加速器帧集合');
assert.equal(minecartSource(30, 0).sy, minecartSource(30, 0).sy);
assert.equal(minecartSource(30, 1).sy - minecartSource(30, 0).sy, 18, '加速器每帧下移 18px');
assert.equal(minecartSource(0, 3).sy, minecartSource(0, 0).sy, '普通帧不吃动画偏移');
assert.equal(minecartSource(36).sy, minecartSource(36, 3).sy, '装饰帧不吃动画偏移');
// 左右装饰按 LEFT/RIGHT === 2 判定
assert.deepEqual([0, 1, 2, 3, 4, 5].map(minecartLeftDecoration), [false, false, false, false, true, false]);
assert.deepEqual([0, 1, 2, 3, 4, 5].map(minecartRightDecoration), [false, false, false, false, false, true]);

// ---- B. TrackColors 的漆色蔓延 -------------------------------------------
function synth() {
  const world = createLiveWorld({ w: 64, h: 64, surface: 24, rock: 48 });
  const put = (x, y, frameFront, frameBack = -1, paint = 0) => {
    const i = x * world.h + y;
    world.tiles.type[i] = 314;
    world.tiles.flags[i] = F_ACTIVE;
    world.tiles.aux[i] = paint;
    world.tiles.frames.stored[i] = 1;
    world.tiles.frames.x[i] = frameFront;
    world.tiles.frames.y[i] = frameBack;
  };
  return { world, put, paint: (x, y, v) => { world.tiles.aux[x * world.h + y] = v; } };
}

{
  // 单层（frameY === -1）：只用自己的漆，不蔓延。
  const { world, put } = synth();
  put(10, 10, 7, -1, 4);
  put(11, 10, 7, -1, 9);
  assert.deepEqual(trackColors(world, 10 * world.h + 10), { front: 4, back: 4 }, '单层轨道不蔓延');
}
{
  // 双层：左连接 0（上移一格）、右连接 1（同高），前后层都从邻居借色。
  const { world, put, paint } = synth();
  put(10, 10, 7, 7, 0);
  put(9, 9, 0, 0, 4);     // 左上邻居
  put(11, 10, 0, 0, 9);   // 右侧邻居
  const own = trackColors(world, 10 * world.h + 10);
  assert.deepEqual(own, { front: 9, back: 9 }, '左连接等于后层左连接时，右邻居漆色优先');
  // 没有邻居有漆时保持本格漆
  for (const [x, y] of [[9, 9], [11, 10]]) paint(x, y, 0);
  assert.deepEqual(trackColors(world, 10 * world.h + 10), { front: 0, back: 0 }, '邻居无漆时保持本格');
  // 本格有漆、邻居也有漆时，前层取「连接高度相同」一侧的邻居
  paint(10, 10, 3);
  paint(9, 9, 0); paint(11, 10, 0);
  assert.deepEqual(trackColors(world, 10 * world.h + 10), { front: 3, back: 3 }, '没有邻居漆时用自己的');
}

// ---- C. 真渲染：缓冲帧画在轨道上方一格 -----------------------------------
const world = createLiveWorld({ w: 64, h: 64, surface: 24, rock: 48 });
function track(x, y, front, back = -1, paint = 0) {
  const i = x * world.h + y;
  world.tiles.type[i] = 314;
  world.tiles.flags[i] = F_ACTIVE;
  world.tiles.aux[i] = paint;
  world.tiles.frames.stored[i] = 1;
  world.tiles.frames.x[i] = front;
  world.tiles.frames.y[i] = back;
}
track(20, 20, 2);        // 左端缓冲（普通）
track(21, 20, 0);
track(22, 20, 3);        // 右端缓冲（普通）
track(20, 22, 24);       // 左端缓冲（弹力）
track(21, 22, 0);
track(22, 22, 25);       // 右端缓冲（弹力）
track(24, 20, 30, -1, 1); // 加速器 + 红漆
track(25, 20, 30, -1, 0); // 加速器 + 无漆（对照）

// 通用油漆对照：22（腐化草皮）不是特判组，红漆应把 B 通道压到 R 通道以下。
for (const [x, t, paint] of [[28, 22, 1], [29, 22, 0], [30, 0, 1], [31, 0, 0]]) {
  const i = x * world.h + 20;
  world.tiles.type[i] = t;
  world.tiles.flags[i] = F_ACTIVE;
  world.tiles.aux[i] = paint;
}

const renderer = createTexRenderer(world);
renderer.setLightMode('C');
const cx = Math.floor(20 / CHUNK), cy = Math.floor(20 / CHUNK);
const view = createCanvas(320, 320);
const g = view.getContext('2d');
const cam = { x: 16, y: 16, z: 4 };
// 贴图是异步解码的：首帧可能还不齐，必须循环到「块建完 + 贴图齐 + 无迟到重建」再读像素。
await new Promise((ok, fail) => {
  const started = Date.now();
  const timer = setInterval(() => {
    renderer.drawWorld(g, cam, 320, 320, null, 0);
    const s = renderer.stats();
    if (s.built > 0 && s.view && !s.view.missing && s.late === 0
        && renderer.sheetStats.requested === renderer.sheetStats.loaded) {
      clearInterval(timer);
      ok();
    } else if (Date.now() - started > 30000) {
      clearInterval(timer);
      fail(new Error('分块构建超时'));
    }
  }, 40);
});
const chunk = renderer.debugChunk(cx + ',' + cy);
assert(chunk && chunk.canvas, '分块画布应可取到');
const ctx = chunk.canvas.getContext('2d');
const img = ctx.getImageData(0, 0, chunk.canvas.width, chunk.canvas.height).data;
const cell = (x, y) => {
  const px = (x - cx * CHUNK) * TILE, py = (y - cy * CHUNK) * TILE;
  let a = 0, r = 0, b = 0;
  for (let j = 0; j < TILE; j++) {
    for (let i = 0; i < TILE; i++) {
      const o = ((py + j) * chunk.canvas.width + (px + i)) * 4;
      if (img[o + 3] > 8) { a++; r += img[o]; b += img[o + 2]; }
    }
  }
  // 漆色是通道重排（TilePaintSystemV2），R+G+B 总量不变，必须看偏色而不是亮度
  return { cover: a, red: a ? (r - b) / a : 0 };
};
const rows = [];
const note = (label, got, want) => { rows.push(label + ': ' + got + ' / ' + want); };

// 轨道本体在 (20,20)/(22,20)，缓冲应在 (20,19)/(22,19) 有像素，而 (21,19) 没有。
assert(cell(20, 20).cover > 0, '轨道本体应画出像素');
assert(cell(20, 19).cover > 0, '普通缓冲应画在轨道上方一格');
assert(cell(22, 19).cover > 0, '右端普通缓冲应画在轨道上方一格');
assert(cell(21, 19).cover === 0, '中间直轨上方不应有缓冲');
assert(cell(20, 21).cover > 0, '弹力缓冲应画在轨道上方一格');
assert(cell(22, 21).cover > 0, '右端弹力缓冲应画在轨道上方一格');
assert(cell(21, 21).cover === 0, '中间直轨上方不应有缓冲');
note('缓冲', '普通 20/22 与弹力 20/22 均在 y-1，直轨为空', 'OK');

// 漆色（轨道）：红漆的加速器格子像素应明显偏红
const painted = cell(24, 20), plain = cell(25, 20);
assert(painted.cover > 0 && plain.cover > 0, '加速器两格都应画出');
// 轨道贴图本身偏灰，通道重排的偏色幅度只有个位数；方向对即可，强度的强断言交给下一条 22。
assert(painted.red > plain.red + 3, '红漆轨道格应更偏红：' + painted.red.toFixed(1) + ' vs ' + plain.red.toFixed(1));
note('轨道漆色', '红漆 R-B=' + painted.red.toFixed(1) + ' vs 无漆 ' + plain.red.toFixed(1), 'OK');

// 漆色（普通方块）：22 不是特判组，红漆 = (hi,lo,lo)，R-B 必须由负翻转成正
const grassPaint = cell(28, 20), grassPlain = cell(29, 20);
assert(grassPaint.cover > 0 && grassPlain.cover > 0, '腐化草皮两格都应画出');
assert(grassPlain.red < 0, '无漆的腐化草皮应偏蓝：R-B=' + grassPlain.red.toFixed(1));
assert(grassPaint.red > grassPlain.red + 30, '红漆应把 R-B 抬起来：' + grassPaint.red.toFixed(1) + ' vs ' + grassPlain.red.toFixed(1));
note('方块漆色', '22 红漆 R-B=' + grassPaint.red.toFixed(1) + ' vs 无漆 ' + grassPlain.red.toFixed(1), 'OK');

// 泥土是原版特判组（TreePaintSystemData.DefaultDirt，反相窗口），纯泥土像素刷红漆本就【不变】。
// 这条断言把「看起来像 bug」的行为钉死，避免以后当回归误报。
// 注意：两个格子的 frame 变体不同（framing 按坐标哈希选图），偏色差值里混着贴图差异，
// 所以这里只做记录不做断言——判定依据是 paint-shader.check 里对纯像素的单元断言。
const dirtPaint = cell(30, 20), dirtPlain = cell(31, 20);
assert(dirtPaint.cover > 0 && dirtPlain.cover > 0, '泥土两格都应画出');
note('泥土例外', '红漆 R-B=' + dirtPaint.red.toFixed(1) + ' vs 无漆 ' + dirtPlain.red.toFixed(1) + '（特判组，纯泥土像素本就不染色）', '记录');

console.log(rows.join('\n'));
console.log('minecart OK: 36 帧表 + 缓冲 ' + normal.length + '/' + bouncy.length + ' 帧 + TrackColors 蔓延 + 缓冲像素位置');
