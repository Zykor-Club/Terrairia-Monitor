
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(HERE, 'data');
const read = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
const hex = (s) => [parseInt(s.slice(1,3),16), parseInt(s.slice(3,5),16), parseInt(s.slice(5,7),16), parseInt(s.slice(7,9),16)];
const pack = (map, ids, fallback) => ids.map((id) => { const c = map.get(id) || fallback; return ((c[3]<<24) | (c[2]<<16) | (c[1]<<8) | c[0]) >>> 0; });
const idsOf = (arr) => arr.map(a => a.id);
const mkMap = (arr) => new Map(arr.map(a => [a.id, hex(a.color)]));
const tiles = read('tiles.json'), walls = read('walls.json'), paints = read('paints.json'), gcs = read('globalColors.json');
const tId = idsOf(tiles), wId = idsOf(walls), pId = idsOf(paints);
const tArr = pack(mkMap(tiles), tId, [255,0,255,255]);
const wArr = pack(mkMap(walls), wId, [255,0,255,255]);
const pArr = pack(mkMap(paints), pId, [255,0,255,255]);
const gc = Object.fromEntries(gcs.map(g => [g.name, hex(g.color)]));
const b64 = (u32) => { const b = Buffer.alloc(u32.length*4); u32.forEach((v,i)=>b.writeUInt32LE(v, i*4)); return b.toString('base64'); };
const out = '// 自动生成（tools/gen-tedit-colors.mjs）：TEdit 的小地图配色表，别手改。\n' +
  'export const TILE_IDS = ' + JSON.stringify(tId) + ';\n' +
  'export const TILE_COLORS = (() => { const s = atob("' + b64(tArr) + '"); const n = s.length/4, a = new Uint32Array(n); for (let i=0;i<n;i++) a[i] = s.charCodeAt(i*4)|(s.charCodeAt(i*4+1)<<8)|(s.charCodeAt(i*4+2)<<16)|(s.charCodeAt(i*4+3)<<24); return a; })();\n' +
  'export const WALL_IDS = ' + JSON.stringify(wId) + ';\n' +
  'export const WALL_COLORS = (() => { const s = atob("' + b64(wArr) + '"); const n = s.length/4, a = new Uint32Array(n); for (let i=0;i<n;i++) a[i] = s.charCodeAt(i*4)|(s.charCodeAt(i*4+1)<<8)|(s.charCodeAt(i*4+2)<<16)|(s.charCodeAt(i*4+3)<<24); return a; })();\n' +
  'export const PAINT_IDS = ' + JSON.stringify(pId) + ';\n' +
  'export const PAINT_COLORS = (() => { const s = atob("' + b64(pArr) + '"); const n = s.length/4, a = new Uint32Array(n); for (let i=0;i<n;i++) a[i] = s.charCodeAt(i*4)|(s.charCodeAt(i*4+1)<<8)|(s.charCodeAt(i*4+2)<<16)|(s.charCodeAt(i*4+3)<<24); return a; })();\n' +
  'export const GLOBAL = ' + JSON.stringify(Object.fromEntries(Object.entries(gc).map(([k,v]) => [k, ((v[3]<<24)|(v[2]<<16)|(v[1]<<8)|v[0])>>>0]))) + ';\n' +
  'const ti = new Uint16Array(1024); for (let i=0;i<TILE_IDS.length;i++) if (TILE_IDS[i] < 1024) ti[TILE_IDS[i]] = i;\n' +
  'const wi = new Uint16Array(512); for (let i=0;i<WALL_IDS.length;i++) if (WALL_IDS[i] < 512) wi[WALL_IDS[i]] = i;\n' +
  'const pi = new Uint16Array(32); for (let i=0;i<PAINT_IDS.length;i++) if (PAINT_IDS[i] < 32) pi[PAINT_IDS[i]] = i;\n' +
  'export const tileColor = (id) => (id < 1024 ? TILE_COLORS[ti[id]] : 0xff00ff);\n' +
  'export const wallColor = (id) => (id < 512 ? WALL_COLORS[wi[id]] : 0xff00ff);\n' +
  'export const paintColor = (id) => (id < 32 ? PAINT_COLORS[pi[id]] : 0xff00ff);\n';
fs.writeFileSync(path.join(HERE, '..', 'client', 'src', 'world', 'tedit-colors.js'), out);
console.log('wrote tedit-colors.js', (out.length/1024).toFixed(1) + 'KB', 'tiles', tId.length, 'walls', wId.length, 'paints', pId.length);