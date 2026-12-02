// 自检：泥土/石块合并（WorldGen 的 mergeUp/… 是静态字段，WorldGen.cs:4121-4127）。
// 回归背景：mergeX 曾被当成每个递归深度自己的局部变量，父调用（泥土分支 :82388）读到自己的 false，
// 于是泥土永远不合并石头，交界处多一圈边 + 透出背景的黑缝。
import assert from 'node:assert/strict';
import { createFraming } from '../client/src/world/framing.js';

const F_ACTIVE = 1;
function makeWorld(w, h) {
  const type = new Uint16Array(w * h), flags = new Uint8Array(w * h);
  return {
    w, h, rockLayer: Math.floor(h * 0.6), worldSurface: Math.floor(h * 0.4),
    tiles: { type, flags, slope: new Uint8Array(w * h), half: new Uint8Array(w * h), fnum: new Uint8Array(w * h) },
    frames: { x: new Int16Array(w * h), y: new Int16Array(w * h), stored: new Uint8Array(w * h) },
    set(x, y, t) { const i = x * h + y; type[i] = t; flags[i] = t >= 0 ? F_ACTIVE : 0; },
  };
}
function grid(n, fill) {
  const w = makeWorld(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) w.set(x, y, fill);
  return w;
}

// ① 泥土里的石块：石头应当把四邻都标成 -2（与泥土合并），并置 merge 旗
const A = grid(11, 0);
A.set(5, 5, 1);
const fa = createFraming(A);
const stone = fa.debug(5, 5, false);
assert.deepEqual([stone.sc.up, stone.sc.down, stone.sc.left, stone.sc.right], [-2, -2, -2, -2], '石头的泥土四邻应被标成 -2');
assert.deepEqual(stone.merge, { up: true, down: true, left: true, right: true }, '石头四向都应置 merge 旗');

// ② 石头里的泥土口袋：泥土应取内部帧（fy=18），而不是孤立/边缘帧
const B = grid(11, 1);
B.set(5, 5, 0);
const fb = createFraming(B);
const pocket = fb.debug(5, 5, false);
assert.equal(pocket.frame.fy, 18, `泥土口袋应取内部帧(fy=18)，实际 fy=${pocket.frame.fy}（边缘帧说明没合并）`);
assert.equal(pocket.frame.fx % 18, 0, '帧起点应对齐 18px 网格');

// ③ 口袋四邻的石头也都取合并帧（fy>=18 属于「和泥土相接」的行）
for (const [dx, dy, name] of [[0, -1, '上'], [0, 1, '下'], [-1, 0, '左'], [1, 0, '右']]) {
  const nb = fb.debug(5 + dx, 5 + dy, false);
  assert.ok(nb.frame.fy >= 18, `泥土口袋${name}侧的石头应取合并帧，实际 fy=${nb.frame.fy}`);
}

console.log('OK 泥土/石块合并自检通过：merge 旗为静态语义，泥土口袋取内部帧 fy=18');