// 从 PNG 裁一块出来放大：node crop-png.mjs in.png out.png x y w h [scale]
import fs from 'node:fs';
import zlib from 'node:zlib';
import { encodePNG } from './xnb2png.cjs';
const [inp, outp, X, Y, CW, CH, SC] = process.argv.slice(2);
const x0 = +X, y0 = +Y, cw = +CW, ch = +CH, sc = +(SC || 1);
const buf = fs.readFileSync(inp);
let p = 8, W = 0, H = 0, idat = [];
while (p < buf.length) { const len = buf.readUInt32BE(p); const t = buf.toString('ascii', p + 4, p + 8); const d = buf.subarray(p + 8, p + 8 + len); if (t === 'IHDR') { W = d.readUInt32BE(0); H = d.readUInt32BE(4); } if (t === 'IDAT') idat.push(d); p += 12 + len; }
const raw = zlib.inflateSync(Buffer.concat(idat));
const stride = W * 4 + 1;
const out = Buffer.alloc(cw * sc * ch * sc * 4);
for (let y = 0; y < ch * sc; y++) for (let x = 0; x < cw * sc; x++) {
  const sx = x0 + Math.floor(x / sc), sy = y0 + Math.floor(y / sc);
  const o = (sy * stride + 1 + sx * 4);
  const d = (y * cw * sc + x) * 4;
  out[d] = raw[o]; out[d+1] = raw[o+1]; out[d+2] = raw[o+2]; out[d+3] = 255;
}
fs.writeFileSync(outp, encodePNG(cw * sc, ch * sc, out));
console.log('wrote', outp, cw*sc + 'x' + ch*sc);
