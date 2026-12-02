import fs from 'node:fs';
import { parseWorld, F_ACTIVE } from '../client/src/world/wld.js';
const w = parseWorld(new Uint8Array(fs.readFileSync(process.argv[2])));
const n = w.tiles.type.length;
const tp = new Map(), wp = new Map();
for (let i = 0; i < n; i++) {
  const a = w.tiles.aux ? w.tiles.aux[i] : 0;
  if (a) tp.set(a, (tp.get(a) || 0) + 1);
  const wa = w.tiles.waux ? w.tiles.waux[i] : 0;
  if (wa) wp.set(wa, (wp.get(wa) || 0) + 1);
}
const fmt = (m) => [...m.entries()].sort((x, y) => y[1] - x[1]).map(([k, v]) => k + ':' + v).join(' ');
console.log('world', w.name, w.w + 'x' + w.h);
console.log('tile paint', fmt(tp));
console.log('wall paint', fmt(wp));
