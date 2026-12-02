// 用法：node MapViewer/tools/gen-light-sources.mjs [Terraria 反编译根] [输出 JS]
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';

const source = resolve(process.argv[2] ?? fileURLToPath(new URL('../../_analysis/decompiled/terraria1461n/Terraria/', import.meta.url)));
const output = resolve(process.argv[3] ?? fileURLToPath(new URL('../client/src/world/light-sources.js', import.meta.url)));
const read = (file) => readFileSync(resolve(source, file), 'utf8').replace(/\r\n/g, '\n');
const main = read('Main.cs'), scanner = read('Graphics/Light/TileLightScanner.cs'), torch = read('ID/TorchID.cs');

function block(text, marker) {
  const at = text.indexOf(marker), start = text.indexOf('{', at + marker.length);
  if (at < 0 || start < 0) throw new Error('找不到 ' + marker);
  let depth = 1;
  for (let end = start + 1; end < text.length; end++) {
    if (text[end] === '{') depth++;
    if (text[end] === '}' && --depth === 0) return {
      body: text.slice(start + 1, end).replace(/^\n|\n[ \t]*$/g, ''),
      line: text.slice(0, at).split('\n').length,
      end: text.slice(0, end).split('\n').length,
    };
  }
  throw new Error('未闭合 ' + marker);
}

const assignments = [...main.matchAll(/\btileLighted\[(\w+)\]\s*=\s*(true|false);/g)];
const loop = main.match(/for \(int (\w+) = (\d+); \1 <= (\d+); \1\+\+\)\s*\{[^{}]+if \(\1 > (\d+)\)\s*\{\s*tileLighted\[\1\] = true;/);
if (!loop) throw new Error('找不到 Main.cs 的亮砖循环，需核对新版初始化顺序');
const [, loopName, loopMin, loopMax, loopGate] = loop;
const lit = new Map();
for (const [, id, value] of assignments) {
  if (/^\d+$/.test(id)) lit.set(+id, value === 'true');
  else if (id === loopName && value === 'true') {
    for (let t = Math.max(+loopMin, +loopGate + 1); t <= +loopMax; t++) lit.set(t, true);
  } else throw new Error('未识别 tileLighted 索引 ' + id);
}
const ids = [...lit].filter(([, on]) => on).map(([id]) => id).sort((a, b) => a - b);
const torchColors = [];
for (const [, id, components, provider] of torch.matchAll(/array\[(\d+)\] = (?:new ConstantTorchLight\(([^)]+)\)|default\((\w+)TorchLight\));/g)) {
  torchColors[+id] = components ? components.split(',').map(s => Number(s.trim().replace(/f$/, ''))) : provider;
}
if (torchColors.length !== +torch.match(/short Count = (\d+)/)?.[1] || Object.keys(torchColors).length !== torchColors.length) {
  throw new Error('火把款式表不完整');
}

const tile = block(scanner, 'private void ApplyTileLight(');
const tileSwitch = block(tile.body, 'switch (tile.type)');
const wall = block(scanner, 'private void ApplyWallLight(');
const wallSwitch = block(wall.body, 'switch (tile.wall)');
const liquid = block(scanner, 'private void ApplyLiquidLight(');
const topCases = (body, tabs) => [...body.matchAll(new RegExp('^' + '\t'.repeat(tabs) + 'case (\\d+):', 'gm'))].map(m => +m[1]);
const tileCaseIds = topCases(tileSwitch.body, 3), wallIds = topCases(wallSwitch.body, 2).sort((a, b) => a - b);
const providers = Object.fromEntries(['Demon', 'Shimmer', 'Disco'].map(name => {
  const type = block(torch, 'struct ' + name + 'TorchLight');
  return [name, block(type.body, 'void GetRGB(')];
}));
for (const value of torchColors) if (typeof value === 'string' && !providers[value]) throw new Error('新火把光源 ' + value);

function translate(body) {
  const js = body
    .replace(/\bMain\.tile\[x, y\]/g, 'tile')
    .replace(/\bTorchID\.TorchColor\(([^,]+), out R, out G, out B\);/g, '[R, G, B] = torchColor($1, scene);')
    .replace(/\bPortalHelper\.GetPortalColor\(Main\.myPlayer, (\d)\)\.ToVector3\(\) \* ([\d.]+)f/g, 'scaleRgb(portalColor(scene, $1), $2 / 255)')
    .replace(/\bnew Color\(230, 230, 230, 0\)\.MultiplyRGBA\(Main\.hslToRgb\(([^\n]+)\)\)/g, 'colorBytes(hsl($1), 230)')
    .replace(/\bcolor \*= ([\d.]+)f;/g, 'color = color.map(v => Math.trunc(v * $1));')
    .replace(/\bMain\.hslToRgb\(([^\n]+?)\)\.ToVector3\(\) \* ([\d.]+)f/g, 'scaleRgb(hsl($1), $2 / 255)')
    .replace(/\bLiquidRenderer\.GetShimmerBaseColor\(x, y\)(?: \* ([\d.]+)f)?/g,
      (_, scale) => 'shimmerColor(x, y, scene.timeForVisualEffects, ' + (scale ?? 1) + ')')
    .replace(/\bWorldGen\.SolidTile3\(x, y - 1\)/g, 'solidAbove(world, x, y)')
    .replace(/\bMain\.jellyfishCageMode\[num21, num20\]/g, 'scene.jellyfishCageMode?.[num21]?.[num20]')
    .replace(/\bMathHelper\.Clamp\(/g, 'clamp(')
    .replace(/\bMath\.Cos\(/g, 'Math.cos(')
    .replace(/\bMain\.(GlobalTimeWrappedHourly|Disco[RGB]|cageFrames|dayTime|demonTorch|moondialCooldown|mouseTextColor|raining|sundialCooldown|time(?:ForVisualEffects)?)\b/g,
      (_, key) => 'scene.' + ({ GlobalTimeWrappedHourly: 'globalTimeWrappedHourly' }[key] ?? key))
    .replace(/\b(?:LightIsBlocked\(tile\)|tile\.invisibleBlock\(\)|tile\.color\(\)|tile\.wallColor\(\))/g,
      (key) => ({ 'LightIsBlocked(tile)': 'blocked', 'tile.invisibleBlock()': 'invisible', 'tile.color()': 'paint', 'tile.wallColor()': 'paint' })[key])
    .replace(/(?<![\w.])(tile\.frame[XY]|num18|num19)\s*\/\s*(\d+)\b/g, 'idiv($1, $2)')
    .replace(/\btile\.(frameX|frameY|type|wall|liquid)\b/g, '$1')
    .replace(/\btile\.lava\(\)/g, '(kind === 1)')
    .replace(/\btile\.shimmer\(\)/g, '(kind === 3)')
    .replace(/\(int\)\(/g, 'Math.trunc(')
    .replace(/\((?:float|double|int)\)/g, '')
    .replace(/\b((?:\d+\.\d*|\d+)(?:[Ee][+-]?\d+)?)f\b/g, '$1')
    // C# 允许不同 case 重复声明相同的局部名。函数内 var 可保留各分支的初始化点。
    .replace(/\b(?:float|double|int|bool|Vector[34]|Color) (\w+)/g, 'var $1')
    .replace(/\b(lightColor|shimmerBaseColor|vector\d*)\.([XYZ])\b/g, (_, name, channel) => name + '[' + 'XYZ'.indexOf(channel) + ']')
    .replace(/\bcolor\.([RGB])\b/g, (_, channel) => 'color[' + 'RGB'.indexOf(channel) + ']');
  const unresolved = js.match(/\b(?:Main|WorldGen|MathHelper|TorchID|PortalHelper|LiquidRenderer|Vector[34]|Color|tile\.|goto|out)\b/);
  if (unresolved) throw new Error('未处理的 C# 依赖 ' + unresolved[0] + '：' + js.slice(unresolved.index - 30, unresolved.index + 65));
  return js;
}

function indent(body, spaces) {
  const lines = translate(body).split('\n'), base = Math.min(...lines.filter(s => s.trim()).map(s => s.match(/^\t*/)[0].length));
  return lines.map(s => ' '.repeat(spaces) + s.slice(base).replace(/\t/g, '  ')).join('\n');
}
function sourceList(name, values) {
  return 'const ' + name + ' = [\n' + Array.from({ length: Math.ceil(values.length / 18) }, (_, i) =>
    '  ' + values.slice(i * 18, i * 18 + 18).join(', ') + ',').join('\n') + '\n];';
}

const preamble = `// 由 tools/gen-light-sources.mjs 生成。基线 Terraria 1.4.6.1。
// 源码 TileLightScanner.cs:${liquid.line}–${liquid.end}, ${wall.line}–${wall.end}, ${tile.line}–${tile.end}，TorchID.cs，Main.cs。
import { paintColor } from './paint.js';
import { F_ACTIVE, F_INACTIVE, COAT_INVISIBLE_BLOCK } from './wld.js';
import { TILE_BLOCK_LIGHT } from './light-block.js';
import { MAIN } from './vanilla-sets.js';

${sourceList('LIT_IDS', ids)}
${sourceList('WALL_IDS', wallIds)}
${sourceList('TILE_CASE_IDS', tileCaseIds.sort((a, b) => a - b))}
export { TILE_CASE_IDS };
function mask(ids) {
  const a = new Uint8Array(ids.at(-1) + 1);
  for (const id of ids) a[id] = 1;
  return a;
}
export const LIGHTED = mask(LIT_IDS);
export const WALL_LIGHTED = mask(WALL_IDS);
export const TORCH_COLORS = ${JSON.stringify(torchColors)};

const idiv = (n, d) => Math.trunc(n / d);
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const scaleRgb = (rgb, factor) => rgb.map(v => v * factor);
const colorBytes = (rgb, factor) => rgb.map(v => Math.trunc(v * factor / 255));

export function emitterScene(scene = {}, time = 27000, dayTime = true) {
  // 场景 RGB 使用 0–1。未提供 Disco 状态时用白色。
  const rgb = scene.discoRgb ?? [scene.discoR ?? 1, scene.discoG ?? 1, scene.discoB ?? 1];
  return {
    ...scene,
    time: scene.time ?? time, dayTime: scene.dayTime ?? dayTime,
    demonTorch: scene.demonTorch ?? ${Number(main.match(/float demonTorch = ([\d.]+)f;/)[1])}, // Main.cs 的初值
    mouseTextColor: scene.mouseTextColor ?? 222,
    DiscoR: rgb[0] * 255, DiscoG: rgb[1] * 255, DiscoB: rgb[2] * 255,
    cageFrames: scene.cageFrames ?? ${Number(main.match(/int cageFrames = (\d+);/)[1])},
    globalTimeWrappedHourly: scene.globalTimeWrappedHourly ?? 0,
    sundialCooldown: scene.sundialCooldown ?? 0, moondialCooldown: scene.moondialCooldown ?? 0,
    timeForVisualEffects: scene.timeForVisualEffects ?? 0,
    raining: scene.raining ?? false,
  };
}

// Main.cs:49211–49264，RGB 先量化为 byte，再进入 Vector3。
function hsl(hue, sat, light) {
  const hi = light < 0.5 ? light * (1 + sat) : light + sat - light * sat;
  const lo = 2 * light - hi;
  return [hue + 1 / 3, hue, hue - 1 / 3].map(t => {
    if (t < 0) t++;
    if (t > 1) t--;
    const v = 6 * t < 1 ? lo + (hi - lo) * 6 * t
      : 2 * t < 1 ? hi : 3 * t < 2 ? lo + (hi - lo) * (2 / 3 - t) * 6 : lo;
    const c = v * 255, i = Math.floor(c);
    return c - i === 0.5 ? i + (i & 1) : Math.round(c);
  });
}

function portalColor(scene, id) {
  // PortalHelper.cs:380–393，缺少玩家网络状态时走单人模式配色。
  if (scene.netMode) return hsl((0.5 + (scene.myPlayer ?? 0) * 0.16 + id * 0.08) % 1, 1, 0.5);
  return id ? hsl(0.52, 1, 0.6) : hsl(0.12, 1, 0.5);
}

// LiquidRenderer.cs:762–764,804–807。
function shimmerColor(x, y, ticks, scale) {
  const wave = Math.sin(((x + y / 6) / 10 - ticks / 360) * 6.2831854820251465);
  const k = 0.1 + 0.4 * wave;
  return [(165 + 40 * k) / 255 * scale, (130 + 75 * k) / 255 * scale, (14 + k) / 15 * scale];
}

function solidAbove(world, x, y) {
  if (!world || x <= 0 || x >= world.w - 1 || y <= 1 || y >= world.h) return false;
  const i = x * world.h + y - 1, f = world.tiles.flags[i], t = world.tiles.type[i];
  return (f & (F_ACTIVE | F_INACTIVE)) === F_ACTIVE && MAIN.tileSolid[t] && !MAIN.tileSolidTop[t];
}

// 无原版 scanner 的测量种子时，保留随机分布均值。可传入当前 scanner seed 复现抖动。
const meanRandom = { Next: (min, max) => (min + max - 1) / 2, NextFloat: () => 0.5 };
function randomAt(scene, x, y) {
  if (scene.lightRandomSeed == null) return meanRandom;
  const nextSeed = s => (s * 25214903917n + 11n) & 0xffffffffffffn;
  let seed = nextSeed(BigInt(x + 2654435769 + 64 * y + Math.floor(y / 4))) ^ BigInt(scene.lightRandomSeed);
  const bits = n => Number((seed = nextSeed(seed)) >> BigInt(48 - n));
  return {
    Next(min, max) {
      const range = max - min;
      if ((range & -range) === range) return min + Math.floor(range * bits(31) / 2147483648);
      let sample, rem;
      do { sample = bits(31); rem = sample % range; } while (sample - rem + range - 1 >= 2147483648);
      return min + rem;
    },
    NextFloat: () => bits(24) / 16777216,
  };
}

export function torchColor(style, scene = emitterScene()) {
  let r, g, b;
  const value = TORCH_COLORS[style];
  switch (value) {
${Object.entries(providers).map(([name, p]) => '    case ' + JSON.stringify(name) + ':\n' + indent(p.body, 6) + '\n      return [r, g, b];').join('\n')}
    default: return value ?? [0, 0, 0];
  }
}

export function tileEmission(type, frameX = 0, frameY = 0, paint = 0, scene = emitterScene(),
  x = 0, y = 0, world = null, invisible = false, lightColor = [0, 0, 0], localRandom = randomAt(scene, x, y)) {
  if (!LIGHTED[type]) return null;
  let R = 0, G = 0, B = 0, flag = false;
  switch (type) {
${indent(tileSwitch.body, 4)}
  }
  // 此 flag 是发光规则中的油漆门，独立于 fullbright 涂层。
  return flag && paint ? paintColor(paint).slice(0, 3).map(v => v / 255) : [R, G, B];
}

export function wallEmission(wall, blocked = false, paint = 0, scene = emitterScene(), localRandom = meanRandom) {
  if (!WALL_LIGHTED[wall]) return null;
  let num = 0, num2 = 0, num3 = 0, flag = false;
  switch (wall) {
${indent(wallSwitch.body, 4)}
  }
  return flag && paint ? paintColor(paint).slice(0, 3).map(v => v / 765) : [num, num2, num3];
}

export function mixLiquidLight(kind, liquid, scene, lightColor) {
${indent(liquid.body, 2)}
}

// TileLightScanner.cs:87–105 先墙，再方块，最后按源码阈值比较液体。
export function applyEmittedLight(world, frames, scene, x, y, i, kind, r, g, b, idx) {
  const tiles = world.tiles;
  const type = tiles.type[i], wall = tiles.wall[i], active = (tiles.flags[i] & F_ACTIVE) !== 0;
  const invisible = Boolean(tiles.coat?.[i] & COAT_INVISIBLE_BLOCK);
  const localRandom = randomAt(scene, x, y);
  const color = [r[idx], g[idx], b[idx]];
  const mix = (e) => {
    if (!e) return;
    for (let c = 0; c < 3; c++) color[c] = Math.max(color[c], e[c]);
  };
  if (WALL_LIGHTED[wall]) mix(wallEmission(wall, active && !!TILE_BLOCK_LIGHT[type] && (!invisible || !!scene.showEcho),
    tiles.waux?.[i] ?? 0, scene, localRandom));
  if (active && LIGHTED[type]) mix(tileEmission(type, frames?.x?.[i] ?? 0, frames?.y?.[i] ?? 0,
    tiles.aux?.[i] ?? 0, scene, x, y, world, invisible, color, localRandom));
  mixLiquidLight(kind, tiles.liquid[i], scene, color);
  r[idx] = color[0]; g[idx] = color[1]; b[idx] = color[2];
}
`;

// 生成前验证 JS 语法，源码新增语法时保持原生成物可用。
new Script(preamble.replace(/^import .*;\n/gm, '').replace(/^export \{ .* \};\n/gm, '').replace(/^export /gm, ''));
writeFileSync(output, preamble, 'utf8');
console.log(`light-sources: ${ids.length} LIGHTED, ${tileCaseIds.length} tile cases, ${wallIds.length} wall cases, ${torchColors.length} torch styles.`);
