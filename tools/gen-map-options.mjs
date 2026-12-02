import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Script } from 'node:vm';

const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
const sourcePath = resolve(process.argv[2] ?? resolve(projectRoot,
  '_analysis/decompiled/terraria1461n/Terraria/Map/MapHelper.cs'));
const palettePath = resolve(process.argv[3] ?? resolve(projectRoot,
  'MapViewer/client/src/world/map-colors.js'));
const outputPath = resolve(process.argv[4] ?? resolve(projectRoot,
  'MapViewer/client/src/world/map-options.js'));
const terrariaDir = resolve(dirname(sourcePath), '..');

const map = readFileSync(sourcePath, 'utf8');
const worldGen = readFileSync(resolve(terrariaDir, 'WorldGen.cs'), 'utf8');
const tileId = readFileSync(resolve(terrariaDir, 'ID/TileID.cs'), 'utf8');
const { TILE_OPTION_COUNTS, WALL_OPTION_COUNTS } = await import(pathToFileURL(palettePath));
const { MAIN } = await import(pathToFileURL(resolve(dirname(palettePath), 'vanilla-sets.js')));

function requireMatch(value, pattern, label) {
  const match = value.match(pattern);
  if (!match) throw new Error('找不到 ' + label);
  return match;
}

function extractBlock(source, marker, label) {
  const match = requireMatch(source, marker, label);
  const start = source.indexOf('{', match.index + match[0].length);
  let depth = 0;
  for (let end = start; end >= 0 && end < source.length; end++) {
    if (source[end] === '{') depth++;
    if (source[end] !== '}' || --depth !== 0) continue;
    return {
      body: source.slice(start + 1, end).replace(/^\r?\n|[ \t]*$/g, ''),
      startLine: source.slice(0, match.index).split('\n').length,
      endLine: source.slice(0, end).split('\n').length,
    };
  }
  throw new Error('未闭合的代码块 ' + label);
}

function indentBody(body) {
  const lines = body.trimEnd().split(/\r?\n/);
  const prefix = requireMatch(lines[0], /^[ \t]*/, '代码缩进')[0];
  return lines.map((line) => line.replace(prefix, '  ').replace(/\t/g, '  ')).join('\n');
}

function translate(body, label) {
  const locals = Array.from(body.matchAll(/\bint (\w+)\b/g), (match) => match[1]);
  const allowedNames = new Set([
    ...locals, 'switch', 'case', 'default', 'if', 'else', 'break', 'return',
    'let', 'const', 'tileType', 'wall', 'x', 'y', 'frameX', 'frameY', 'world', 'scene',
    'zoneCorrupt', 'zoneCrimson', 'zoneHallow', 'baseOption', 'idiv',
    'isMushroomTree', 'isBeach', 'getCactusType', 'getBiomeInfluence',
    'evil', 'good', 'crimson', 'corruptCount', 'crimsonCount', 'hallowedCount',
    'corruptCount2', 'crimsonCount2', 'hallowedCount2',
  ]);
  const js = body
    .replace(/\btileCache\.(frame[XY])\b/g, '$1')
    .replace(/\bMain\.SceneMetrics\.Zone(Corrupt|Crimson|Hallow)\b/g, 'scene?.zone$1')
    .replace(/\bx < WorldGen\.beachDistance \|\| x > Main\.maxTilesX - WorldGen\.beachDistance\b/g, 'isBeach(world, x)')
    .replace(/\bWorldGen\.(GetCactusType|GetBiomeInfluence)\(([^;\n]*?), out var (\w+), out var (\w+), out var (\w+)\);/g,
      (_, method, args, a, b, c) => 'const [' + [a, b, c].join(', ') + '] = '
        + method[0].toLowerCase() + method.slice(1) + '(world, ' + args + ');')
    .replace(/\bint (\w+)\b/g, 'let $1')
    .replace(/\(uint\)(\w+)/g, '($1 >>> 0)')
    .replace(/\b(\d+)u\b/g, '$1')
    .replace(/\b(\w+(?:\s*%\s*\d+)?)\s*\/\s*(\d+)\b/g, 'idiv($1, $2)')
    .replace(/\breturn;/g, 'return baseOption;');

  // 版本升级时遇到新语法或新外部依赖，显式失败并让维护者检查。
  const unsupportedSyntax = js.match(/[^\w\s()[\]{},.;:?<>=!+\-*&|%]/);
  const unsupportedName = js.match(/\b[A-Za-z_]\w*\b/g)?.find((name) => !allowedNames.has(name));
  if (unsupportedSyntax || unsupportedName) {
    throw new Error(label + ' 有未支持的语法或依赖 ' + (unsupportedName ?? unsupportedSyntax[0]));
  }
  return indentBody(js);
}

function optionCounts(ids, counts, label) {
  return Object.fromEntries([...new Set(ids)].sort((a, b) => a - b).map((id) => {
    if (!Number.isInteger(counts[id]) || counts[id] < 0) {
      throw new Error(label + ' ' + id + ' 缺少调色板选项');
    }
    return [id, counts[id]];
  }));
}

function readTileSet(name) {
  const pattern = new RegExp('\\b' + name + ' = Factory\\.CreateBoolSet\\(([^)]*)\\);');
  const [, args] = requireMatch(tileId, pattern, 'TileID.Sets.' + name);
  if (!/^(?:false,\s*)?\d+(?:,\s*\d+)*$/.test(args)) {
    throw new Error('无法转译 TileID.Sets.' + name);
  }
  return args.replace(/^false,\s*/, '').split(',').map(Number);
}

const tile = extractBlock(map, /^[ \t]*public static void GetTileBaseOption\([^\r\n]+/m, 'GetTileBaseOption');
const tileType = extractBlock(map, /^[ \t]*private static void GetTileType\([^\r\n]+/m, 'GetTileType');
const wall = extractBlock(map, /^[ \t]*private static void GetWallType\([^\r\n]+/m, 'GetWallType');
const wallSwitch = extractBlock(wall.body, /^[ \t]*switch \(wall\)/m, '墙 option switch');
const mushroom = requireMatch(tileType.body,
  /\bcase (\d+):\s+if \(WorldGen\.IsThisAMushroomTree\(i, j\)\)\s*\{\s*baseOption = (\d+);/,
  '蘑菇树 option');
const remap = requireMatch(tileType.body,
  /\bcase (\d+):\s+if \(tileCache\.frameX \/ (\d+) == (\d+)\)\s*\{\s*num = (\d+);\s*baseType = tileLookup\[num\];/,
  '调色板类型替换');
const mushroomTile = Number(mushroom[1]);
const switchHead = requireMatch(tile.body, /^([ \t]*)switch \(tileType\)\r?\n[ \t]*\{/m, '方块 option switch');
const prefix = switchHead[1];
const tileIds = Array.from(tile.body.matchAll(new RegExp('^' + prefix + 'case (\\d+):', 'gm')),
  (match) => Number(match[1]));
const withMushroom = tile.body.replace(switchHead[0], switchHead[0]
  + '\n' + prefix + 'case ' + mushroomTile + ':'
  + '\n' + prefix + '\tif (isMushroomTree(world, x, y, frameX, frameY))'
  + '\n' + prefix + '\t{'
  + '\n' + prefix + '\t\tbaseOption = ' + mushroom[2] + ';'
  + '\n' + prefix + '\t}'
  + '\n' + prefix + '\tbreak;');
const wallIds = Array.from(wallSwitch.body.matchAll(/\bcase (\d+):/g), (match) => Number(match[1]));
if (!/\bbaseOption\s*=/.test(wallSwitch.body)) throw new Error('墙 switch 缺少 option 规则');
const tileCode = translate(withMushroom, 'GetTileBaseOption');
const wallCode = translate(wallSwitch.body
  .replace(/^[ \t]*newColor = 0;\r?\n/gm, '')
  .replace(/\bi\b/g, 'x'), 'GetWallType');
const counts = optionCounts([...tileIds, mushroomTile], TILE_OPTION_COUNTS, 'Tile');
const wallCounts = optionCounts(wallIds, WALL_OPTION_COUNTS, 'Wall');
const trunks = readTileSet('IsATreeTrunk');
const corrupt = readTileSet('Corrupt');
const crimson = readTileSet('Crimson');
const hallow = readTileSet('Hallow');
const [, beachDistance] = requireMatch(worldGen, /\bint beachDistance = (\d+);/, 'beachDistance');
const [, mushroomGround] = requireMatch(worldGen, /\bcase (\d+):\s*return TreeTypes\.Mushroom;/, '蘑菇树地面类型');
const solids = Array.from(MAIN.tileSolid.keys()).filter((id) => MAIN.tileSolid[id] === 1);
if (!solids.length) throw new Error('vanilla-sets.js 缺少 tileSolid');

const sourceName = relative(resolve(terrariaDir, '..', '..', '..'), sourcePath).replaceAll('\\', '/');
const output = [
  '// 自动生成，勿手改。运行 node MapViewer/tools/gen-map-options.mjs。',
  '// 源文件：_analysis/' + sourceName,
  '// GetTileType: ' + tileType.startLine + '–' + tileType.endLine
    + '，GetWallType: ' + wall.startLine + '–' + wall.endLine
    + '，GetTileBaseOption: ' + tile.startLine + '–' + tile.endLine,
  '// 提取日期（UTC）：' + new Date().toISOString().slice(0, 10),
  '',
  'const tileOptionCounts = Object.freeze(' + JSON.stringify(counts) + ');',
  'const wallOptionCounts = Object.freeze(' + JSON.stringify(wallCounts) + ');',
  'const treeTrunks = Object.freeze(' + JSON.stringify(trunks) + ');',
  'const corruptTiles = Object.freeze(' + JSON.stringify(corrupt) + ');',
  'const crimsonTiles = Object.freeze(' + JSON.stringify(crimson) + ');',
  'const hallowTiles = Object.freeze(' + JSON.stringify(hallow) + ');',
  'const solidTiles = Object.freeze(' + JSON.stringify(Object.fromEntries(solids.map((id) => [id, 1]))) + ');',
  'const beachDistance = ' + beachDistance + ';',
  'const mushroomGround = ' + mushroomGround + ';',
  `
function idiv(value, divisor) {
  return Math.trunc(value / divisor);
}

function tileIndex(world, x, y, padding = 0) {
  if (!world?.tiles || x < padding || y < padding
    || x >= world.w - padding || y >= world.h - padding) return -1;
  return x * world.h + y;
}

// WorldGen.GetTreeBottom / GetTreeTypeAndTreeBottom (WorldGen.cs:63870 / :63487).
function isMushroomTree(world, x, y, frameX, frameY) {
  if (!world?.tiles) return false;
  const column = idiv(frameX, 22);
  const row = idiv(frameY, 22);
  if ((column === 3 && row <= 2) || (column === 2 && row >= 6)) x++;
  else if ((column === 4 && row >= 3 && row <= 5) || (column === 1 && row >= 6 && row <= 8)
    || (column === 3 && row >= 9)) x--;

  let index = tileIndex(world, x, y);
  if (index < 0) return false;
  const { type, flags } = world.tiles;
  while (y < world.h - 1 && (!(flags[index] & 1) || treeTrunks.includes(type[index]))) {
    y++;
    index++;
  }
  return Boolean((flags[index] & 1) && type[index] === mushroomGround);
}

// WorldGen.GetCactusType (WorldGen.cs:47972). tileSolid 来自同版本的 vanilla-sets.js。
function getCactusType(world, x, y, frameX, frameY) {
  if (frameX === 36 || (frameX === 108 && frameY === 18)) x--;
  if (frameX === 54 || (frameX === 108 && frameY !== 18)) x++;
  let index = tileIndex(world, x, y, 2);
  if (index < 0) return [false, false, false];

  const { type, flags } = world.tiles;
  const lastY = y + 20;
  let foundCactus = Boolean((flags[index] & 1) && type[index] === 80);
  while (!(flags[index] & 1) || !solidTiles[type[index]] || !foundCactus) {
    if ((flags[index] & 1) && type[index] === 80) foundCactus = true;
    y++;
    if (y > lastY || y >= world.h - 2) break;
    index++;
  }
  const ground = (flags[index] & 1) ? type[index] : -1;
  return [ground === 112, ground === 116, ground === 234];
}

// WorldGen.GetBiomeInfluence (WorldGen.cs:48035) counts types even on inactive tiles.
function getBiomeInfluence(world, startX, endX, startY, endY) {
  let corrupt = 0;
  let crimson = 0;
  let hallow = 0;
  for (let x = startX; x <= endX; x++) {
    for (let y = startY; y <= endY; y++) {
      const index = tileIndex(world, x, y);
      if (index < 0) continue;
      const type = world.tiles.type[index];
      if (corruptTiles.includes(type)) corrupt++;
      if (crimsonTiles.includes(type)) crimson++;
      if (hallowTiles.includes(type)) hallow++;
    }
  }
  return [corrupt, crimson, hallow];
}

function isBeach(world, x) {
  return !!world?.tiles && (x < beachDistance || x > world.w - beachDistance);
}

function boundedOption(option, count) {
  return Number.isInteger(option) && option > 0 && option < count ? option : 0;
}

/**
 * x/y are absolute world tile coordinates; frameX/Y are source frame pixels.
 * Pass the effective palette type from mapTilePaletteType for GetTileType remaps.
 * Optional context is { world: { w, h, tiles: { type, flags } }, scene },
 * with column-major tile arrays and optional boolean scene.zoneCorrupt/Crimson/Hallow.
 * Missing world or scene data gives option 0 for the corresponding contextual rules.
 */
export function tileOption(type, x, y, frameX, frameY, context) {
  const count = Number.isInteger(type) ? tileOptionCounts[type] : 0;
  if (!(count > 1)) return 0;
  return boundedOption(getTileBaseOption(type, x, y, frameX, frameY, context?.world, context?.scene), count);
}

export function wallOption(wall, x, y, frameX) {
  const count = Number.isInteger(wall) ? wallOptionCounts[wall] : 0;
  if (!(count > 1)) return 0;
  return boundedOption(getWallBaseOption(wall, x), count);
}
`,
  'export function mapTilePaletteType(type, frameX) {',
  '  return type === ' + remap[1] + ' && idiv(frameX, ' + remap[2] + ') === ' + remap[3] + ' ? ' + remap[4] + ' : type;',
  '}',
  '',
  'function getTileBaseOption(tileType, x, y, frameX, frameY, world, scene) {',
  '  let baseOption = 0;',
  tileCode,
  '  return baseOption;',
  '}',
  '',
  'function getWallBaseOption(wall, x) {',
  '  let baseOption = 0;',
  '  switch (wall) {',
  wallCode,
  '  }',
  '  return baseOption;',
  '}',
  '',
].join('\n');

new Script(output.replace(/^export /gm, ''), { filename: outputPath });
writeFileSync(outputPath, output, 'utf8');
console.log('已生成 ' + outputPath + '（' + Object.keys(counts).length + ' 个 Tile case，'
  + wallIds.length + ' 个墙 case，含仅影响油漆的 case）');
