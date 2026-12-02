import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const ROOT='C:/Users/星梦/Desktop/02_TShock服务器';
const { parseWorld } = await import(pathToFileURL(ROOT+'/MapViewer/client/src/world/wld.js').href);
const { createFraming } = await import(pathToFileURL(ROOT+'/MapViewer/client/src/world/framing.js').href);
const buf = fs.readFileSync(ROOT+'/AIAgent-v2/_testserver/tshock/Worlds/PixelArt.wld');
const w = parseWorld(buf.buffer.slice(buf.byteOffset, buf.byteOffset+buf.byteLength));
const t0=performance.now(); const fr = createFraming(w); const t1=performance.now();
let n=0; const t2=performance.now();
for (let cy=0; cy<4; cy++) for (let cx=0; cx<4; cx++)
  for (let y=cy*64; y<cy*64+64; y++) for (let x=cx*64; x<cx*64+64; x++) { fr.source(x,y); n++; }
const t3=performance.now();
console.log(JSON.stringify({createMs:+(t1-t0).toFixed(1), cells:n, frameMs:+(t3-t2).toFixed(1), usPerCell:+(((t3-t2)*1000)/n).toFixed(2), stats: fr.stats()}));
