import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mapTilePaletteType, tileOption, wallOption } from '../client/src/world/map-options.js';

const paletteOverride = process.env.MAP_OPTIONS_PALETTE;
const { TILE_LOOKUP, TILE_OPTION_COUNTS, WALL_LOOKUP, WALL_OPTION_COUNTS } = await import(
  paletteOverride ? pathToFileURL(resolve(paletteOverride)) : '../client/src/world/map-colors.js'
);

let examples = 0;
function equal(actual, expected, label) {
  assert.equal(actual, expected, label);
  examples++;
}

const tile = (type, expected, { x = 0, y = 0, fx = 0, fy = 0, context } = {}) =>
  equal(tileOption(type, x, y, fx, fy, context), expected,
    'Tile ' + type + ' at (' + x + ', ' + y + '), frame (' + fx + ', ' + fy + ')');

for (const type of [160, 627, 628, 692]) {
  for (let option = 0; option < 9; option++) tile(type, option, { x: 10, y: 8 + option });
}

for (let option = 0; option < 7; option++) {
  tile(178, option, { fx: option * 18 });
  tile(178, option, { fx: option * 18 + 17 });
}

for (const [type, fx, fy, expected] of [
  [1, 0, 0, 0], [1, 163, 778, 0], [4, 0, 0, 0], [4, 66, 0, 0],
  [19, 0, 864, 1], [15, 0, 800, 1], [518, 0, 53, 2], [519, 0, 90, 5],
  [572, 0, 107, 2], [21, 359, 0, 0], [21, 360, 0, 1], [441, 612, 0, 4],
  [467, 16 * 36, 0, 3], [468, 20 * 36, 0, 12], [28, 0, 900, 2],
  [653, 0, 899, 8], [560, -36, 0, 0], [560, 107, 0, 2], [591, 300, 0, 8],
  [591, 324, 0, 0], [597, 593, 0, 10], [597, 594, 0, 0], [650, 73 * 18, 0, 11],
  [649, 9 * 36, 4 * 18, 11], [185, 9 * 36, 4 * 18, 11], [428, 0, 18, 0],
  [184, 219, 0, 9], [184, 220, 0, 10], [-1, 0, 0, 0], [2.5, 0, 0, 0],
  [TILE_OPTION_COUNTS.length, 0, 0, 0], [65535, 100, 100, 0], [NaN, 0, 0, 0],
]) tile(type, expected, { fx, fy });

for (const [n, expected] of [[12, 1], [16, 2], [37, 0], [41, 3], [46, 4], [74, 1]]) {
  tile(240, expected, { fx: (n % 36) * 54, fy: Math.trunc(n / 36) * 54 });
}

for (let x = 20; x < 26; x++) equal(wallOption(27, x, 42, 36), x % 2, 'Wall 27 at ' + x);
for (const wall of [-1, 1, 21, 88, 9999, NaN]) equal(wallOption(wall, 7, 42, 36), 0, 'Wall ' + wall);
equal(mapTilePaletteType(184, 219), 184, 'Tile 184 before remap');
equal(mapTilePaletteType(184, 220), 627, 'Tile 184: first remapped frame');
equal(mapTilePaletteType(184, 241), 627, 'Tile 184: last remapped frame');
equal(mapTilePaletteType(184, 242), 184, 'Tile 184 after remap');
equal(mapTilePaletteType(178, 220), 178, 'Other palette type unchanged');
tile(mapTilePaletteType(184, 220), 7, { x: 4, y: 3, fx: 220 });

const w = 1000, h = 24;
const world = { w, h, tiles: { type: new Uint16Array(w * h), flags: new Uint8Array(w * h) } };
const context = { world };
function setTile(x, y, id, active = true) {
  world.tiles.type[x * h + y] = id;
  world.tiles.flags[x * h + y] = active ? 1 : 0;
}
setTile(94, 3, 5);
setTile(95, 4, 5);
setTile(95, 7, 70);
tile(5, 0, { x: 94, y: 3, fx: 66 });
tile(5, 1, { x: 94, y: 3, fx: 66, context });
tile(5, 1, { x: 95, y: 4, context });
setTile(95, 7, 2);
tile(5, 0, { x: 94, y: 3, fx: 66, context });

setTile(16, 4, 80);
setTile(15, 4, 80);
for (const [ground, expected] of [[53, 0], [112, 1], [116, 2], [234, 3]]) {
  setTile(15, 7, ground);
  tile(80, expected, { x: 16, y: 4, fx: 36, context });
}
tile(80, 0, { x: 16, y: 4, fx: 36 });
tile(80, 0, { x: 2, y: 4, fx: 36, context });

tile(461, 0);
tile(461, 1, { context: { scene: { zoneCorrupt: true, zoneCrimson: true, zoneHallow: true } } });
tile(461, 2, { context: { scene: { zoneCrimson: true, zoneHallow: true } } });
tile(461, 3, { context: { scene: { zoneHallow: true } } });

tile(529, 0, { x: 379, y: 3 });
tile(529, 1, { x: 379, y: 3, context });
tile(529, 0, { x: 380, y: 3, context });
tile(529, 0, { x: 620, y: 3, context });
tile(529, 1, { x: 621, y: 3, context });
for (const [ground, expected] of [[109, 2], [199, 3], [23, 4]]) {
  setTile(500, 4, ground, false);
  tile(529, expected, { x: 500, y: 3, context });
}

const object = { x: 500, y: 4, fx: 36, fy: 54, context };
setTile(498, 5, 23);
setTile(499, 5, 199);
setTile(500, 5, 109);
setTile(497, 5, 23); // Outside the rectangle.
tile(530, 1, object);
setTile(500, 5, 0);
tile(530, 2, object);
setTile(499, 5, 0);
tile(530, 3, object);
setTile(498, 5, 0);
tile(530, 0, object);

let ranges = 0;
function checkRange(result, count, lookup, name) {
  assert.ok(Number.isInteger(result) && result >= 0 && result < Math.max(1, count),
    name + ' returned option ' + result + ' with ' + count + ' palette entries');
  if (!lookup) assert.equal(result, 0, name + ' has no palette entry');
  ranges++;
}

const frames = [-32768, -36, -1, 0, 17, 18, 35, 36, 54, 108, 220, 539, 864, 1390, 32767];
for (let type = 0; type < TILE_OPTION_COUNTS.length; type++) {
  for (let i = 0; i < frames.length; i++) {
    const fx = frames[i], fy = frames[frames.length - 1 - i];
    checkRange(tileOption(type, i, i * 2, fx, fy, context),
      TILE_OPTION_COUNTS[type], TILE_LOOKUP[type], 'Tile ' + type);
  }
}
for (let wall = 0; wall < WALL_OPTION_COUNTS.length; wall++) {
  for (const x of [-1, 0, 1, 2, 3]) {
    checkRange(wallOption(wall, x, 2, 36), WALL_OPTION_COUNTS[wall], WALL_LOOKUP[wall], 'Wall ' + wall);
  }
}

console.log('map-options OK: ' + examples + ' expected-value cases, ' + ranges + ' palette range checks.');
