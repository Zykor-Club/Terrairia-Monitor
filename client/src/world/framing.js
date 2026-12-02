// Terraria 1.4.6.1 原版选帧（WorldGen.TileFrameCosmetic）解释器
// 程序 = framing-program.js（WorldGen.cs:82050-85461 转译），数据 = vanilla-sets.js
// 语义参照 _analysis/ref/Open-Terraria/src/render/VanillaFraming.ts（作者已与反编译逐位对拍）
// 世界数组布局与 wld.js 一致：i = x * h + y（列优先）
//
// 两条硬约束（踩过的坑）：
//   1) C# 里 TileFrameCosmetic 的局部变量是函数级的，递归调用 TileFrame 时会开新的一份；
//      所以每个递归深度必须有独立 scope，不能共用——否则递归回来后 R / up / TU 全被覆盖，
//      「四面全连」的石头会被算成「顶部暴露」(18,0)。这里按 depth 池化 scope。
//   2) SETREF.rockLayer 在程序里是数值（Main.rockLayer 的 y），不是谓词；用 getter 取活值。
import { PROGRAM } from './framing-program.js';
import { MAIN, SETS, LARGE_FRAME_VALUE, TILE_MERGE_PAIRS, N } from './vanilla-sets.js';

const TILECOUNT = 800;
const CACHE_STRIDE = 100000;
const F_ACTIVE = 1;
const MAX_DEPTH = 32;

const bits = (a) => (t) => (t >= 0 && t < N ? a[t] === 1 : false);
const FALSE = () => false;

// 二维合并矩阵：只有 Main.cs:3818 SetupTileMerge 的 6 对
const MERGE_ROWS = new Map();
for (const [a, b] of TILE_MERGE_PAIRS) {
  if (!MERGE_ROWS.has(a)) MERGE_ROWS.set(a, new Uint8Array(N));
  if (!MERGE_ROWS.has(b)) MERGE_ROWS.set(b, new Uint8Array(N));
  MERGE_ROWS.get(a)[b] = 1;
  MERGE_ROWS.get(b)[a] = 1;
}

let rockLayerG = 0;

// 集合名归一：S.foo / S["Sets.foo"] 落到同一张表
const setCache = new Map();
function setFn(name) {
  if (!name) return null;
  let fn = setCache.get(name);
  if (fn !== undefined) return fn;
  const bare = String(name).replace(/^(Conversion|Sets)\./, '');
  if (bare === 'rockLayer') fn = null; // 数值，不是谓词
  else if (bare === 'AllTiles') fn = () => true;
  else if (bare === 'NeedsGrassFraming') fn = (t) => t === 633;
  else if (bare === 'NeedsGrassFramingDirt') fn = (t) => (t === 633 ? 57 : 0);
  else if (bare === 'BlockMergesWithMergeAllBlock') fn = blockMergesAll;
  else if (bare === 'tileLargeFrames') fn = (t) => LARGE_FRAME_VALUE[t] || 0;
  else if (MAIN[bare]) fn = bits(MAIN[bare]);
  else if (SETS[bare]) fn = bits(SETS[bare]);
  else fn = null;
  setCache.set(name, fn);
  return fn;
}

function blockMergesAll(t) {
  return !!MAIN.tileSolid[t] && !MAIN.tileSolidTop[t] && t !== 10 && t !== 387 && t !== 541;
}

const SET_FN_NAMES = [
  'tileSolid', 'tileSolidTop', 'tileBrick', 'tileStone', 'tileMoss', 'tilePile', 'tileBlendAll',
  'tileMergeDirt', 'tileRope', 'tileNoAttach', 'tileFrameImportant', 'tileLargeFrames',
  'Dirt', 'Mud', 'Ash', 'Snow', 'IcesSnow', 'IcesSlush', 'DontMergeWithSnow', 'OreMergesWithMud',
  'ForcedDirtMerging', 'MergesWithClouds', 'GrassSpecial', 'JungleSpecial', 'HellSpecial', 'Ore',
  'Platforms', 'HasSlopeFrames', 'ChecksForMerge', 'MergesWithDirtInASpecialWay', 'tileMossBrick',
  'AllTiles', 'BlockMergesWithMergeAllBlock',
  'Conversion.Grass', 'Conversion.MergesWithDirtInASpecialWay', 'Conversion.Moss', 'Conversion.MossBrick',
  'Moss', 'MossBrick', 'NeedsGrassFraming', 'NeedsGrassFramingDirt',
];
const S = {};
for (const n of SET_FN_NAMES) {
  const f = setFn(n);
  S[n] = f ?? FALSE;
}
// SETREF.rockLayer 在程序里当数值用（j>SETREF.rockLayer），必须活取值
Object.defineProperty(S, 'rockLayer', { get: () => rockLayerG, enumerable: true, configurable: true });
S.tileMerge = (a, b) => {
  const row = MERGE_ROWS.get(a);
  return row ? row[b] === 1 : false;
};
const SETREF = S;
const LOC = { mergesWithDirtInASpecialWay: (t) => (setFn('MergesWithDirtInASpecialWay') || FALSE)(t) };

// ---------- 表达式编译（解构该表达式实际用到的全部标识符） ----------
// C# 的 int num2..num23 / bool flag..flag17 是函数级声明；这里初始化为 0 / false
const PRE_LOCALS = [];
for (let k = 1; k <= 23; k++) PRE_LOCALS.push('num' + k);
for (let k = 2; k <= 17; k++) PRE_LOCALS.push('flag' + k);
const IDENT_RE = /(\.)?([A-Za-z_]\w*)/g;
const KEYWORDS = new Set(['true', 'false', 'null', 'undefined', 'new', 'typeof', 'in', 'of']);
const exprCache = new Map();

function compileExpr(expr) {
  let fn = exprCache.get(expr);
  if (fn) return fn;
  // 先把字符串字面量挖空，再抓非属性名标识符（S["Mud"] 里的 Mud 不进解构）
  const bare = expr.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/'(?:[^'\\]|\\.)*'/g, "''");
  const names = new Set();
  IDENT_RE.lastIndex = 0;
  let m;
  while ((m = IDENT_RE.exec(bare))) {
    if (m[1] || KEYWORDS.has(m[2])) continue;
    names.add(m[2]);
  }
  const params = [...names].join(',');
  fn = new Function('sc', '"use strict";' + (params ? 'const {' + params + '} = sc;' : '') + 'return (' + expr + ');');
  exprCache.set(expr, fn);
  return fn;
}
function ev(expr, sc) {
  return compileExpr(expr)(sc);
}
// ---------- 世界适配 ----------
function idxOf(st, x, y) {
  return x * st.h + y;
}
function inBounds(st, x, y) {
  return x >= 0 && y >= 0 && x < st.w && y < st.h;
}
function activeAt(st, x, y) {
  return (st.flags[idxOf(st, x, y)] & F_ACTIVE) !== 0;
}

// WorldGen.GetRopeEnds（:70592-70639）
function ropeEnds(st, x, y, range) {
  let top = -1;
  let bottom = -1;
  for (let d = 1; d <= range; d++) {
    const yy = y - d;
    if (!inBounds(st, x, yy)) break;
    if (!activeAt(st, x, yy)) break;
    if (MAIN.tileRope[st.typeAt(x, yy, idxOf(st, x, yy))]) { top = yy; break; }
  }
  const num = y - top;
  for (let j = 1 + num; j <= range + 1; j++) {
    const yy = top + j;
    if (!inBounds(st, x, yy)) break;
    if (!activeAt(st, x, yy)) break;
    if (MAIN.tileRope[st.typeAt(x, yy, idxOf(st, x, yy))]) { bottom = yy; break; }
  }
  return [top, bottom];
}

let stGlobal = null;
function isRopeAt(x, y) {
  const st = stGlobal;
  if (!inBounds(st, x, y)) return false;
  const idx = idxOf(st, x, y);
  if ((st.flags[idx] & F_ACTIVE) === 0) return false;
  const t = st.typeAt(x, y, idx);
  if (MAIN.tileRope[t]) return true;
  if (t !== 314 && t !== 380 && !(SETS.Platforms[t] === 1)) return false;
  const ends = ropeEnds(st, x, y, 5);
  return ends[0] !== -1 && ends[1] !== -1;
}
const PRED = { IsRope: (x, y) => isRopeAt(x, y) };

// ---------- 邻居句柄（.type 值 / .act() .slope() .half() .tops() .lefts() .rights() .bots()） ----------
function mkTile(st, i, j) {
  const ok = inBounds(st, i, j);
  const idx = ok ? idxOf(st, i, j) : -1;
  const act = ok && (st.flags[idx] & F_ACTIVE) !== 0;
  const slope = ok ? st.slope[idx] : 0;
  return {
    bare: ok,
    type: act ? st.typeAt(i, j, idx) : 0,
    fx: ok ? st.fx[idx] : -1,
    fy: ok ? st.fy[idx] : -1,
    act: () => act,
    slope: () => slope,
    half: () => ok && st.half[idx] === 1,
    tops: () => slope === 1 || slope === 2,
    lefts: () => slope === 1 || slope === 3,
    rights: () => slope === 2 || slope === 4,
    bots: () => slope === 3 || slope === 4,
  };
}

// ---------- 静态协商旗（原版是函数级局部；每次 Cosmetic 头清零） ----------
const mergeFlags = { up: false, down: false, left: false, right: false };

// 由 createFraming() 注入，供模块级 execCall 递归调用
let FRAME_FN = null;
let TRACE = null; // 调试用：记录执行过的语句行号

function resolveArg(expr, sc) {
  const m = /^S\.tileMerge\((\w+)\)$/.exec(expr);
  if (!m) return expr;
  return '__row_' + sc[m[1]];
}

function parseSetRefKey(raw) {
  if (raw.startsWith('SETREF.')) return raw.slice(7);
  const m = raw.match(/^SETREF\[\s*"([^"\]]+)"\s*\]$/);
  return m ? m[1] : null;
}

function lookupSetFn(raw) {
  const k = parseSetRefKey(raw);
  if (k == null) return null;
  if (k.startsWith('__row_')) {
    const row = MERGE_ROWS.get(+k.slice(6));
    return (t) => (row ? row[t] === 1 : false);
  }
  return setFn(k);
}

function tileMergeAttemptExact(sc, args) {
  const myType = ev(args[0], sc);
  const lookforRaw = resolveArg(args[1], sc);
  let excludeRaw = null;
  let dirNames;
  if (args.length === 11) { excludeRaw = resolveArg(args[2], sc); dirNames = args.slice(3); }
  else dirNames = args.slice(2);
  const lookforSet = lookupSetFn(lookforRaw);
  const lookforIsSet = lookforSet != null || parseSetRefKey(lookforRaw) != null;
  const lookforNum = lookforIsSet ? null : ev(lookforRaw, sc);
  const excludeSet = excludeRaw != null ? lookupSetFn(excludeRaw) : null;
  const excludeIsSet = excludeRaw != null && (excludeSet != null || parseSetRefKey(excludeRaw) != null);
  const excludeNum = excludeRaw && !excludeIsSet ? ev(excludeRaw, sc) : null;
  for (const dn of dirNames) {
    const cur = sc[dn];
    if (lookforSet) {
      if (!(cur > -1 && lookforSet(cur))) continue;
    } else if (cur !== lookforNum) continue;
    if (excludeSet && cur > -1 && excludeSet(cur)) continue;
    if (excludeNum !== null && cur === excludeNum) continue;
    sc[dn] = myType;
  }
}

function tileMergeAttemptWeird(sc, args) {
  const myType = ev(args[0], sc);
  const changeTo = ev(args[1], sc);
  const excludeRaw = resolveArg(args[2], sc);
  const excludeSet = lookupSetFn(excludeRaw);
  const excludeIsSet = excludeSet != null || parseSetRefKey(excludeRaw) != null;
  const excludeNum = excludeRaw && !excludeIsSet ? ev(excludeRaw, sc) : null;
  for (const dn of args.slice(3)) {
    const cur = sc[dn];
    if (cur > -1 && cur !== myType && (excludeSet ? !excludeSet(cur) : true) && (excludeNum === null || cur !== excludeNum)) {
      sc[dn] = changeTo;
    }
  }
}

const OPP = { up: 'down', down: 'up', left: 'right', right: 'left' };
const DXDY = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

function tileMergeAttemptFrametest(sc, args, env) {
  const myType = ev(args[2], sc);
  const lookforRaw = resolveArg(args[3], sc);
  const lookforSet = lookupSetFn(lookforRaw);
  const lookforNum = lookforSet ? null : ev(lookforRaw, sc);
  for (const dn of args.slice(4)) {
    const cur = sc[dn];
    const hit = lookforSet ? (cur > -1 && lookforSet(cur)) : cur === lookforNum;
    if (!hit) continue;
    const opp = OPP[dn];
    if (opp) {
      const [dx, dy] = DXDY[dn];
      FRAME_FN(env, env.i + dx, env.j + dy, env.depth + 1);
      if (mergeFlags[opp]) sc[dn] = myType;
    } else {
      sc[dn] = myType;
    }
  }
}

function execCall(s, env, sc) {
  const args = s.args;
  switch (s.fn) {
    case 'TileMergeAttempt':
      tileMergeAttemptExact(sc, args);
      break;
    case 'TileMergeAttemptWeird':
      tileMergeAttemptWeird(sc, args);
      break;
    case 'TileMergeAttemptFrametest':
      tileMergeAttemptFrametest(sc, args, env);
      break;
    case 'TileFrame': {
      const di = ev(args[0], sc);
      const dj = ev(args[1], sc);
      FRAME_FN(env, di, dj, env.depth + 1);
      break;
    }
    case 'Cull': {
      // 我们的 .wld 尚未解析 echo 涂层（coat & 2）；无涂层时 GetTileMergeCulling 恒不触发
      break;
    }
    case 'CactusFrame':
      break;
    default:
      throw new Error('framing: 未实现调用 ' + s.fn + ' @L' + s.line);
  }
}

function evalProgram(stmts, env, sc) {
  for (const s of stmts) {
    if (env.trace) env.trace.push(s.line);
    switch (s.kind) {
      case 'if':
        if (ev(s.cond, sc)) evalProgram(s.then, env, sc);
        else if (s.else) evalProgram(s.else, env, sc);
        break;
      case 'switch': {
        const disc = ev(s.disc, sc);
        const body = s.cases[String(disc)] ?? s.cases.default;
        if (body) evalProgram(body, env, sc);
        break;
      }
      case 'assign': {
        const v = ev(s.expr, sc);
        if (s.target === 'mergeUp') mergeFlags.up = !!v;
        else if (s.target === 'mergeDown') mergeFlags.down = !!v;
        else if (s.target === 'mergeLeft') mergeFlags.left = !!v;
        else if (s.target === 'mergeRight') mergeFlags.right = !!v;
        if (s.target === 'rectX') { if (env.trace) env.trace.push('rectX=' + v + ' @' + s.line); sc.R.x = v; }
        else if (s.target === 'rectY') { if (env.trace) env.trace.push('rectY=' + v + ' @' + s.line); sc.R.y = v; }
        else sc[s.target] = v;
        break;
      }
      case 'call':
        execCall(s, env, sc);
        break;
      case 'break':
      case 'return':
        break;
    }
  }
}

// 每个递归深度一份 scope（等价于 C# 每次调用各自的局部变量）
function makeScope(st) {
  const sc = {
    R: { x: -1, y: -1 }, i: 0, j: 0, NUM: 0, num: 0, NUM11: 0, num11: 0, num6: 0,
    OLDFX: 0, OLDFY: 0,
    up: -1, down: -1, left: -1, right: -1, upLeft: -1, upRight: -1, downLeft: -1, downRight: -1,
    mergeUp: false, mergeDown: false, mergeLeft: false, mergeRight: false,
    FLAG: false, flag: false, resetFrame: true, frameX: 0, frameY: 0,
    HALF: null, SLOPE: null, ROCKLAYER: 0, TILECOUNT: TILECOUNT,
    VNUM: null, BLOCKTYPE: () => 0, VR: null, tileReframeCount: 0, VARIANT: 0, FNUM: 0,
    S, SETREF, LOC, PRED, TU: null, TD: null, TL: null, TR: null, TUL: null, TUR: null, TDL: null, TDR: null,
    rectX: -1, rectY: -1, rectInit: null,
  };
  for (const k of PRE_LOCALS) sc[k] = k.startsWith('flag') ? false : 0;
  sc.HALF = () => st.half[idxOf(st, sc.i, sc.j)] === 1;
  sc.SLOPE = () => st.slope[idxOf(st, sc.i, sc.j)];
  // VR(0,3) 是原版 genRand.Next(0,3) 的替身：必须读独立字段 sc.VARIANT。
  // 之前写成 () => sc.num6 是个真 bug —— 程序第一步就是 `num6 = 0`（WorldGen.cs:82348），
  // 于是变体恒为 0，所有实心块都取 (18,18)。
  sc.VNUM = () => sc.FNUM;
  sc.VR = () => sc.VARIANT % 3;
  // mergeUp/mergeDown/mergeLeft/mergeRight 在原版是 WorldGen 的 **静态字段**（WorldGen.cs:4121-4127），
  // 不是 TileFrameCosmetic 的局部变量：泥土分支（:82388-:82497）先对邻居调 TileFrame()，
  // 再读 mergeX 决定「这一侧算不算同种」，读到的正是子调用写进去的值。
  // 之前它们是每个 depth 自己的普通字段 → 父调用读到自己的 false，泥土永远不合并 → 石头/泥土交界多一圈边 + 黑缝。
  for (const [k, g] of [['mergeUp','up'],['mergeDown','down'],['mergeLeft','left'],['mergeRight','right']]) {
    Object.defineProperty(sc, k, {
      get: () => mergeFlags[g],
      set: (v) => { mergeFlags[g] = !!v; },
      enumerable: true, configurable: true,
    });
  }
  return sc;
}

export function createFraming(world, typeAt = (_x, _y, i) => world.tiles.type[i]) {
  const st = {
    w: world.w,
    h: world.h,
    typeAt,
    flags: world.tiles.flags,
    slope: world.tiles.slope,
    half: world.tiles.half,
    fnum: world.tiles.fnum,
    fx: (world.frames || world.tiles.frames).x,
    fy: (world.frames || world.tiles.frames).y,
    stored: (world.frames || world.tiles.frames).stored,
    rock: world.rockLayer || 0,
  };
  stGlobal = st;
  const scopes = new Array(MAX_DEPTH);
  let cache = new Map();
  const MAX_CACHE = 300000;

  function scopeAt(depth) {
    const d = depth < MAX_DEPTH ? depth : MAX_DEPTH - 1;
    let sc = scopes[d];
    if (!sc) { sc = makeScope(st); scopes[d] = sc; }
    return sc;
  }

  function runCosmeticChain(env) {
    const i = env.i;
    const j = env.j;
    const variant = env.variant;
    const rockLayer = env.rockLayer;
    const depth = env.depth;
    mergeFlags.up = mergeFlags.down = mergeFlags.left = mergeFlags.right = false;
    rockLayerG = rockLayer;
    const sc = scopeAt(depth);
    sc.i = i; sc.j = j;
    sc.R.x = -1; sc.R.y = -1;
    sc.NUM = st.typeAt(i, j, idxOf(st, i, j));
    sc.num = MAIN.tileStone[sc.NUM] ? 1 : sc.NUM;
    sc.num11 = 0;
    sc.VARIANT = variant;
    // 原版 num6 来自 tileCache.frameNumber()（WorldGen.cs:82348-82356）；.wld 基本不存，用变体顶上。
    const storedFn = st.fnum ? st.fnum[idxOf(st, i, j)] : 0;
    sc.FNUM = storedFn || variant;
    // 原版非重要方块的存盘帧是 -1（Terraria\IO\WorldFile.cs:2603-2604），
    // 它同时决定尾巴那段「帧变了就递归四邻」是否触发（WorldGen.cs:85440 要求 frameX/frameY >= 0）。
    const stored = st.stored && st.stored[idxOf(st, i, j)];
    sc.OLDFX = stored ? st.fx[idxOf(st, i, j)] : -1;
    sc.OLDFY = stored ? st.fy[idxOf(st, i, j)] : -1;
    sc.up = sc.down = sc.left = sc.right = -1;
    sc.upLeft = sc.upRight = sc.downLeft = sc.downRight = -1;
    sc.mergeUp = sc.mergeDown = sc.mergeLeft = sc.mergeRight = false;
    sc.FLAG = false; sc.flag = false;
    sc.resetFrame = true;
    sc.frameX = 0; sc.frameY = 0;
    sc.ROCKLAYER = rockLayer;
    sc.tileReframeCount = 0;
    sc.rectX = -1; sc.rectY = -1; sc.rectInit = null;
    for (const k of PRE_LOCALS) sc[k] = k.startsWith('flag') ? false : 0;
    sc.TU = mkTile(st, i, j - 1);
    sc.TD = mkTile(st, i, j + 1);
    sc.TL = mkTile(st, i - 1, j);
    sc.TR = mkTile(st, i + 1, j);
    sc.TUL = mkTile(st, i - 1, j - 1);
    sc.TUR = mkTile(st, i + 1, j - 1);
    sc.TDL = mkTile(st, i - 1, j + 1);
    sc.TDR = mkTile(st, i + 1, j + 1);
    if (TRACE) TRACE.push('--- chain ' + i + ',' + j + ' depth=' + depth);
    evalProgram(PROGRAM, env, sc);
    if (sc.R.x < 0 || sc.R.y < 0) return { fx: 0, fy: 0 };
    return { fx: sc.R.x, fy: sc.R.y };
  }

  function tileFrame(env, i, j, depth) {
    if (depth > 30) return { fx: 0, fy: 0 };
    if (!inBounds(st, i, j)) return { fx: 0, fy: 0 };
    const idx = idxOf(st, i, j);
    if ((st.flags[idx] & F_ACTIVE) === 0) return { fx: 0, fy: 0 };
    const ty = st.typeAt(i, j, idx);
    if (MAIN.tileFrameImportant[ty]) return { fx: st.fx[idx], fy: st.fy[idx] };
    const key = j * CACHE_STRIDE + i;
    const hit = cache.get(key);
    if (hit && hit.v === env.variant) {
      mergeFlags.up = hit.fu; mergeFlags.down = hit.fd; mergeFlags.left = hit.fl; mergeFlags.right = hit.fr;
      return { fx: hit.fx, fy: hit.fy };
    }
    cache.set(key, { fx: 0, fy: 0, v: env.variant, fu: false, fd: false, fl: false, fr: false });
    // 递归要按目标格自己的变体算（原版每次调用各自 genRand/frameNumber）。
    const sub = { i: i, j: j, variant: variantAt(i, j), rockLayer: env.rockLayer, depth: depth, trace: env.trace };
    const res = runCosmeticChain(sub);
    cache.set(key, { fx: res.fx, fy: res.fy, v: env.variant, fu: mergeFlags.up, fd: mergeFlags.down, fl: mergeFlags.left, fr: mergeFlags.right });
    if (cache.size > MAX_CACHE) cache.clear();
    return res;
  }

  // 原版 frameNumber 是 framing 时 genRand.Next(0,3) 写回方块的（WorldGen.cs:82351）；
  // .wld 并不总保存它（West.wld 全 0），没有时按坐标稳定散列合成，保证变体稳定且有变化。
  function variantAt(x, y) {
    const v = st.fnum[idxOf(st, x, y)];
    if (v) return v;
    const h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0;
    return (h >>> 7) % 3;
  }

  FRAME_FN = tileFrame;

  return {
    // 图集源矩形左上角（像素，18 步进）；FI 方块返回存盘帧
    source(x, y) {
      const idx = idxOf(st, x, y);
      const ty = st.typeAt(x, y, idx);
      if ((st.flags[idx] & F_ACTIVE) !== 0 && MAIN.tileFrameImportant[ty]) {
        // 非重要方块存盘帧是 -1；重要方块如果没存（-1）回落到 0，避免把负值喂给 drawImage
        const fx = st.fx[idx], fy = st.fy[idx];
        return { fx: fx > 0 ? fx : 0, fy: fy > 0 ? fy : 0 };
      }
      return tileFrame({ i: x, j: y, variant: variantAt(x, y), depth: 0, rockLayer: st.rock }, x, y, 0);
    },
    invalidate(x0, y0, x1, y1) {
      if (x0 === undefined) { cache.clear(); return; }
      for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
        for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) cache.delete(y * CACHE_STRIDE + x);
      }
    },
    stats() { return { cache: cache.size, exprs: exprCache.size }; },
    // 调试：跑一次并可选记录执行轨迹
    debug(x, y, trace) {
      TRACE = trace ? [] : null;
      try {
        cache.delete(y * CACHE_STRIDE + x);
        const env = { i: x, j: y, variant: variantAt(x, y), depth: 0, rockLayer: st.rock, trace: TRACE };
        const r = tileFrame(env, x, y, 0);
        const sc = scopes[0];
        const pick = {};
        const keys = ['num', 'num6', 'up', 'down', 'left', 'right', 'upLeft', 'upRight', 'downLeft', 'downRight', 'mergeUp', 'mergeDown', 'mergeLeft', 'mergeRight', 'R', 'frameX', 'frameY', 'rectX', 'rectY'];
        for (const k of keys) pick[k] = sc[k];
        return { frame: r, sc: pick, merge: { ...mergeFlags }, trace: TRACE };
      } finally {
        TRACE = null;
      }
    },
    store: st,
  };
}
