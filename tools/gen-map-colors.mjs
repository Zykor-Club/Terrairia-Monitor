// 从 MapHelper.Initialize()（Terraria/Map/MapHelper.cs:209-1790）机械转译出原版小地图配色表。
// 只做「够用的 C# 子集」转译：Color 用 [r,g,b,a]、数组用 JS 数组、for 循环原样。
import fs from 'node:fs';

const SRC = 'C:/Users/星梦/Desktop/02_TShock服务器/_analysis/decompiled/terraria1461n/Terraria/Map/MapHelper.cs';
const OUT = 'C:/Users/星梦/Desktop/02_TShock服务器/MapViewer/client/src/world/map-colors.js';
const TILE_COUNT = 754;
const WALL_COUNT = 367;

const all = fs.readFileSync(SRC, 'utf8').split(/\r?\n/);
let body = all.slice(208, 1790).join('\n'); // 0-based: 209..1790

body = body.replace(/\t/g, ' ');
body = body.replace(/^\s*public static void Initialize\(\)\s*$/m, '');
body = body.replace(/^\s*public static Color MultiplyMapColor[\s\S]*?\n\s*\}\s*$/m, '');
body = body.replace(/Color\[\] array3 = new Color\[4\]\s*\{([\s\S]*?)\};/, (m, inner) => 'const array3 = [' + inner + '];');
body = body.replace(/Color\[\]\[\] (\w+) = new Color\[TileID\.Count\]\[\];/g, 'const $1 = new Array(TILE_COUNT);');
body = body.replace(/Color\[\]\[\] (\w+) = new Color\[WallID\.Count\]\[\];/g, 'const $1 = new Array(WALL_COUNT);');
body = body.replace(/Color\[\] (\w+) = new Color\[(\w+)\];/g, 'let $1 = new Array($2).fill(T);');
body = body.replace(/Color\[\] (\w+) = (array\w*\[[^\]]+\]);/g, 'let $1 = $2;');
body = body.replace(/(\w+)\[i\] = new Color\[13\];/g, '$1[i] = new Array(13).fill(T);');
body = body.replace(/(\w+)\[(\w+)\] = new Color\[2\];/g, '$1[$2] = new Array(2).fill(T);');
body = body.replace(/^[ \t]*Color (\w+) = /gm, 'let $1 = ');
body = body.replace(/TileID\.Count/g, 'TILE_COUNT').replace(/WallID\.Count/g, 'WALL_COUNT');
body = body.replace(/new int\[(\w+)\]/g, 'new Array($1).fill(0)').replace(/new ushort\[(\w+)\]/g, 'new Array($1).fill(0)');
body = body.replace(/new Color\[TileID\.Count\]\[\]/g, 'new Array(TILE_COUNT)');
body = body.replace(/new Color\[WallID\.Count\]\[\]/g, 'new Array(WALL_COUNT)');
body = body.replace(/new Color\[13\]/g, 'new Array(13).fill(T)');
body = body.replace(/new Color\[2\]/g, 'new Array(2).fill(T)');
body = body.replace(/new int\[TileID\.Count\]/g, 'new Array(TILE_COUNT).fill(0)');
body = body.replace(/new int\[WallID\.Count\]/g, 'new Array(WALL_COUNT).fill(0)');
body = body.replace(/new ushort\[TileID\.Count\]/g, 'new Array(TILE_COUNT).fill(0)');
body = body.replace(/new ushort\[WallID\.Count\]/g, 'new Array(WALL_COUNT).fill(0)');
body = body.replace(/new ushort\[6\]/g, 'new Array(6).fill(0)');
body = body.replace(/new ushort\[num16\]/g, 'new Array(num16).fill(0)');
body = body.replace(/new Color\[num16\]/g, 'new Array(num16).fill(T)');
body = body.replace(/new Color\(/g, 'C(');
body = body.replace(/\(int\)(\w+)\.([RGBA])/g, (m, v, ch) => v + '[' + 'RGBA'.indexOf(ch) + ']');
body = body.replace(/\.R\b/g, '[0]').replace(/\.G\b/g, '[1]').replace(/\.B\b/g, '[2]').replace(/\.A\b/g, '[3]');
body = body.replace(/Color\.Transparent/g, 'T');
body = body.replace(/\bColor\.(Black|White|Gray|LightGray|DarkGray)\b/g, 'PC.$1');
body = body.replace(/\(float\)/g, '');
body = body.replace(/(\d+(?:\.\d+)?)f(?![A-Za-z0-9_])/g, '$1');
body = body.replace(/\(byte\)\(/g, 'byte(');
body = body.replace(/\.Length/g, '.length');
body = body.replace(/for \(int (\w+) = /g, 'for (let $1 = ');
body = body.replace(/^[ \t]*(?:int|ushort|float|bool) (\w+) = /gm, 'let $1 = ');
body = body.replace(/^[ \t]*(?:int|ushort|float|bool) (\w+);/gm, 'let $1;');
body = body.replace(/let num21 = \(tilePosition = 1\);/, 'let num21 = 1;');
body = body.replace(/^\s*_ = .*$/gm, '');
body = body.replace(/MultiplyMapColor\(/g, 'mul(');
body = body.replace(/Lang\.BuildMapAtlas\(\);/g, '');

const prelude = [
  'let tileOptionCounts, wallOptionCounts, tileLookup, wallLookup, colorLookup, snowTypes;',
  'let wallRangeStart = 0, wallRangeEnd = 0, liquidPosition = 0, skyPosition = 0, dirtPosition = 0, rockPosition = 0, hellPosition = 0;',
  'let tilePosition = 0, wallPosition = 0;',
].join('\n');
const ret = 'return { tileOptionCounts, wallOptionCounts, tileLookup, wallLookup, colorLookup, snowTypes,' +
  ' wallRangeStart, wallRangeEnd, liquidPosition, skyPosition, dirtPosition, rockPosition, hellPosition };';
const fn = new Function('T', 'C', 'PC', 'mul', 'byte', 'TILE_COUNT', 'WALL_COUNT', prelude + '\n' + body + '\n' + ret);

const T = [0, 0, 0, 0];
const C = (r, g, b, a) => [r | 0, g | 0, b | 0, a === undefined ? 255 : a | 0];
const mul = (c, m) => [c[0] * m, c[1] * m, c[2] * m, c[3]];
const byte = (x) => (x | 0) & 255;
const PC = { Black: [0, 0, 0, 255], White: [255, 255, 255, 255], Gray: [128, 128, 128, 255], LightGray: [211, 211, 211, 255], DarkGray: [169, 169, 169, 255] };
const res = fn(T, C, PC, mul, byte, TILE_COUNT, WALL_COUNT);

const optCount = res.tileOptionCounts;
console.log('optionCounts dirt/stone/torch4 =', optCount[0], optCount[1], optCount[4]);
console.log('dirt', res.colorLookup[res.tileLookup[0]].slice(0, 3), 'stone', res.colorLookup[res.tileLookup[1]].slice(0, 3));
console.log('colorLookup.length', res.colorLookup.length, 'sky', res.skyPosition, 'dirtPos', res.dirtPosition, 'rockPos', res.rockPosition, 'hellPos', res.hellPosition, 'liquidPos', res.liquidPosition);
console.log('sky0', res.colorLookup[res.skyPosition].slice(0, 3), 'sky255', res.colorLookup[res.skyPosition + 255].slice(0, 3));
console.log('wallRange', res.wallRangeStart, res.wallRangeEnd, 'wall1', res.colorLookup[res.wallLookup[1]].slice(0, 3));
console.log('liquid', [0, 1, 2, 3].map(i => res.colorLookup[res.liquidPosition + i].slice(0, 3)));

const u16 = (arr) => 'new Uint16Array([' + arr.join(',') + '])';
const u8 = (arr) => 'new Uint8Array([' + arr.join(',') + '])';
const colors = [];
for (const c of res.colorLookup) colors.push(c[0] & 255, c[1] & 255, c[2] & 255, c[3] & 255);
const out = [
  '// 由 tools/gen-map-colors.mjs 从 MapHelper.Initialize() 生成，不要手改。',
  '// 颜色表布局：COLORS[(lookup[type] + option) * 4 + 0..3] = r,g,b,a',
  'export const TILE_LOOKUP = ' + u16(res.tileLookup) + ';',
  'export const TILE_OPTION_COUNTS = ' + u8(res.tileOptionCounts) + ';',
  'export const WALL_LOOKUP = ' + u16(res.wallLookup) + ';',
  'export const WALL_OPTION_COUNTS = ' + u8(res.wallOptionCounts) + ';',
  'export const COLORS = ' + u8(colors) + ';',
  'export const LIQUID_POS = ' + res.liquidPosition + ';',
  'export const SKY_POS = ' + res.skyPosition + ';',
  'export const DIRT_POS = ' + res.dirtPosition + ';',
  'export const ROCK_POS = ' + res.rockPosition + ';',
  'export const HELL_POS = ' + res.hellPosition + ';',
  'export const WALL_RANGE_START = ' + res.wallRangeStart + ';',
  'export const WALL_RANGE_END = ' + res.wallRangeEnd + ';',
  '',
].join('\n');
fs.writeFileSync(OUT, out);
console.log('wrote', OUT, out.length, 'bytes');