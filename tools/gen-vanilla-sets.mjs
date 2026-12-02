
import fs from 'node:fs';

const ROOT = 'C:/Users/星梦/Desktop/02_TShock服务器/_analysis/decompiled/terraria1461n/Terraria';
const OUT = 'C:/Users/星梦/Desktop/02_TShock服务器/MapViewer/client/src/world/vanilla-sets.js';
const N = 800;

const mainLines = fs.readFileSync(ROOT + '/Main.cs', 'utf8').split(/\r?\n/);
const tileIdSrc = fs.readFileSync(ROOT + '/ID/TileID.cs', 'utf8');
const tileIdLines = tileIdSrc.split(/\r?\n/);

// ---------- Main.cs：Initialize() 里的 flat 数组 ----------
const FLAT = ['tileSolid','tileSolidTop','tileBrick','tileStone','tileMoss','tilePile','tileBlendAll','tileMergeDirt','tileRope','tileNoAttach','tileFrameImportant'];
const flat = {};
for (const n of FLAT) flat[n] = new Set();
const largeFrames = {};
for (const line of mainLines) {
  const m = line.match(/^\t\t(tile[A-Za-z]+)\[(\d+)\] = (true|false|\d+);$/);
  if (!m) continue;
  const name = m[1], idx = +m[2], val = m[3];
  if (name === 'tileLargeFrames') { largeFrames[idx] = +val; continue; }
  if (!FLAT.includes(name)) continue;
  if (val === 'true') flat[name].add(idx); else flat[name].delete(idx);
}

// ---------- TileID.cs：Sets / Conversion 嵌套类里的集合 ----------
const decls = [];
const classStack = [];
let depth = 0;
for (let li = 0; li < tileIdLines.length; li++) {
  const line = tileIdLines[li];
  const cm = line.match(/public static class (\w+)/);
  const dm = line.match(/public static (bool|int)\[\] (\w+) = Factory\.Create(BoolSet|IntSet)\((.*)\);/);
  // 按行内大括号维护嵌套栈（声明行自身不改变层深语义，先记后算）
  if (dm) {
    decls.push({
      line: li + 1,
      cls: classStack.slice(),
      type: dm[1],
      name: dm[2],
      kind: dm[3],
      args: dm[4].trim(),
    });
  }
  let open = 0, close = 0;
  for (const ch of line) { if (ch === '{') open++; else if (ch === '}') close++; }
  if (cm && open > 0) { classStack.push(cm[1]); }
  else if (open || close) { /* 其它块：需要按净深变化维护 */ }
  const netBefore = open - close;
  // 简化：类块结束
  if (close > open) {
    // 可能闭合类块
    for (let k = 0; k < close - open; k++) {
      if (classStack.length) classStack.pop();
    }
  }
}

const sets = {};
const intSets = {};
const unparsed = [];
for (const d of decls) {
  const full = d.cls.length ? d.cls.join('.') + '.' + d.name : d.name;
  const args = d.args;
  if (d.kind === 'BoolSet') {
    // CreateBoolSet(...) / CreateBoolSet(defaultState, ids...)
    const parts = args ? args.split(',').map((s) => s.trim()) : [];
    let def = false;
    let rest = parts;
    if (parts.length && (parts[0] === 'true' || parts[0] === 'false')) { def = parts[0] === 'true'; rest = parts.slice(1); }
    const ids = new Set();
    let bad = null;
    for (const p of rest) {
      if (!p) continue;
      if (p === 'default(int)') ids.add(0);
      else if (/^\d+$/.test(p)) ids.add(+p);
      else bad = p;
    }
    if (bad) { unparsed.push(full + ' <- ' + bad); continue; }
    sets[full] = { def, ids: [...ids] };
  } else {
    const parts = args ? args.split(',').map((s) => parseInt(s.trim(), 10)) : [];
    if (parts.some((x) => Number.isNaN(x))) { unparsed.push(full + ' <- ' + args); continue; }
    const map = {};
    for (let i = 1; i + 1 <= parts.length - 1; i += 2) map[parts[i]] = parts[i + 1];
    intSets[full] = map;
  }
}

const report = {
  flat: Object.fromEntries(FLAT.map((n) => [n, flat[n].size])),
  largeFrames: Object.keys(largeFrames).length,
  sets: Object.keys(sets).length,
  intSets: Object.keys(intSets).length,
  unparsed,
  sampleSets: Object.keys(sets).slice(0, 12),
  convSets: Object.keys(sets).filter((k) => k.includes('.')),
  intSetNames: Object.keys(intSets),
};
console.log(JSON.stringify(report, null, 1));

// ---------- 输出 ----------
const body = [];
body.push('// 自动生成，勿手改：node MapViewer/tools/gen-vanilla-sets.mjs');
body.push('// 数据源：_analysis/decompiled/terraria1461n/Terraria/{Main.cs,ID/TileID.cs}');
body.push('export const N = ' + N + ';');
body.push('');
body.push('const B = (def, ids) => {');
body.push('  const a = new Uint8Array(N);');
body.push('  if (def) a.fill(1);');
body.push('  for (const t of ids) if (t >= 0 && t < N) a[t] = 1;');
body.push('  return a;');
body.push('};');
body.push('');
body.push('// Main.cs 的数组（Initialize() 顶层赋值）');
body.push('export const MAIN = {');
for (const n of FLAT) body.push('  ' + n + ': B(false, [' + [...flat[n]].sort((a, b) => a - b).join(',') + ']),');
body.push('};');
body.push('');
body.push('// Main.tileLargeFrames（数值 1/2，0 表示未设置）');
body.push('export const LARGE_FRAMES = B(false, [' + Object.keys(largeFrames).map(Number).sort((a, b) => a - b).join(',') + ']);');
body.push('export const LARGE_FRAME_VALUE = {' + Object.entries(largeFrames).map(([k, v]) => k + ':' + v).join(',') + '};');
body.push('');
body.push('// TileID.Sets / TileID.Sets.Conversion 的布尔集合');
body.push('export const SETS = {');
for (const k of Object.keys(sets).sort()) {
  const s = sets[k];
  body.push('  ' + JSON.stringify(k) + ': B(' + (s.def ? 'true' : 'false') + ', [' + s.ids.sort((a, b) => a - b).join(',') + ']),');
}
body.push('};');
body.push('');
body.push('// TileID.Sets 的整数集合（CreateIntSet: id → 值）');
body.push('export const INT_SETS = {');
for (const k of Object.keys(intSets).sort()) {
  body.push('  ' + JSON.stringify(k) + ': {' + Object.entries(intSets[k]).map(([a, b]) => a + ':' + b).join(',') + '},');
}
body.push('};');
body.push('');
body.push('// Main.SetupTileMerge()：只有 6 对双向合并（Main.cs:3818-3836）');
body.push('export const TILE_MERGE_PAIRS = [[426,727],[427,728],[428,729],[429,730],[430,731],[431,732]];');
body.push('');
fs.writeFileSync(OUT, body.join('\n'));
console.log('written', OUT, body.join('\n').length, 'bytes');
