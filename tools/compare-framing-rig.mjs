// 逐格对拍我方 framing.source() 与 Open-Terraria 的金标 dump。
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const ROOT = 'C:/Users/星梦/Desktop/02_TShock服务器';
const REF = ROOT + '/_analysis/ref/Open-Terraria/tests';
const { parseWorld } = await import(pathToFileURL(ROOT + '/MapViewer/client/src/world/wld.js').href);
const { createFraming } = await import(pathToFileURL(ROOT + '/MapViewer/client/src/world/framing.js').href);
// 用法：node tools/compare-framing-rig.mjs <一个 FTW 世界>.wld
// 金标 rig-ftw-frames.txt 是用 For the Worthy 世界采的；换成别的世界对拍数字会没意义。
const WORLD = process.argv[2];
if (!WORLD) { console.error('用法: node tools/compare-framing-rig.mjs <FTW 世界>.wld'); process.exit(2); }
const buf = fs.readFileSync(WORLD);
const world = parseWorld(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
world.rockLayer = 1000;  // rig-ftw-frames.txt 采集时用的固定岩层
const fr = createFraming(world);
const fi = new Set(JSON.parse(fs.readFileSync(REF + '/golden/frameImportant.json', 'utf8')));
let ok = 0, miss = 0; const byType = new Map(); const samples = [];
for (const line of fs.readFileSync(REF + '/golden/rig-ftw-frames.txt', 'utf8').split('\n')) {
  if (!line || line.startsWith('#')) continue;
  const p = line.split(','); if (p.length < 9) continue;
  const x=+p[0], y=+p[1], active=+p[2], type=+p[3], fx=+p[4], fy=+p[5], slope=+p[7], fn=+p[8];
  if (!active || fi.has(type)) continue;
  const g = fr.source(x, y);
  const nfx = fx - 18 * fn;
  if (g.fx === nfx && g.fy === fy) ok++;
  else { miss++; byType.set(type,(byType.get(type)||0)+1);
    if (samples.length < 12) samples.push(type+' ('+x+','+y+') slope'+slope+' fn'+fn+' dumpNorm '+nfx+','+fy+' base '+g.fx+','+g.fy+' raw '+fx+','+fy); }
}
console.log('base-rect match', ok, 'miss', miss, '=', (100*ok/(ok+miss)).toFixed(1)+'%');
console.log('miss by type', [...byType.entries()].map(([k,v])=>k+':'+v).join(' '));
console.log(samples.join('\n'));
