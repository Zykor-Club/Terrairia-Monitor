import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { parseWorld, F_ACTIVE, F_SHIMMER, F_LIQUID_SHIFT, F_INACTIVE } from "../client/src/world/wld.js";
import { tileRGB, wallRGB } from "../client/src/world/tile-colors.js";

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

const LIQ = { 1: [47, 111, 208], 2: [216, 98, 42], 3: [200, 160, 58], 4: [192, 96, 208] };
const FALLBACK = [110, 100, 92];

const [input, output] = process.argv.slice(2);
const t0 = Date.now();
const world = parseWorld(readFileSync(input));
const { w, h } = world;
const px = Buffer.alloc(w * h * 3);
const { type, wall, liquid, flags } = world.tiles;

// 每列的地表高度（第一格方块）
const surface = new Int32Array(w).fill(h);
for (let x = 0; x < w; x++) {
  for (let y = 0; y < h; y++) if (flags[x * h + y] & F_ACTIVE) { surface[x] = y; break; }
}

for (let x = 0; x < w; x++) {
  for (let y = 0; y < h; y++) {
    const i = x * h + y;
    const f = flags[i];
    const o = (y * w + x) * 3;
    const above = y < surface[x];
    let r, g, b, has = false;

    if (f & F_ACTIVE) {
      const c = tileRGB(type[i]) || FALLBACK;
      let k = 1;
      if (f & F_INACTIVE) k = 0.55;
      r = c[0] * k; g = c[1] * k; b = c[2] * k; has = true;
    } else if (wall[i]) {
      const c = wallRGB(wall[i]);
      if (c) { r = c[0] * 0.62; g = c[1] * 0.62; b = c[2] * 0.62; has = true; }
    }
    if (!has) {
      if (above) {
        const t = Math.max(0, Math.min(1, y / Math.max(1, surface[x])));
        r = 10 + 26 * t; g = 26 + 46 * t; b = 52 + 62 * t;
      } else {
        r = 8; g = 8; b = 11; // 地下无墙：纯黑
      }
    }
    const liq = liquid[i];
    if (liq > 0) {
      const kind = (f & F_SHIMMER) ? 4 : (((f >> F_LIQUID_SHIFT) & 3) || 1);
      const lc = LIQ[kind] || LIQ[1];
      const a = Math.min(1, liq / 255) * 0.85;
      r = r * (1 - a) + lc[0] * a; g = g * (1 - a) + lc[1] * a; b = b * (1 - a) + lc[2] * a;
    }
    px[o] = r; px[o + 1] = g; px[o + 2] = b;
  }
}
writeFileSync(output, encodePNG(w, h, px));
console.log("wrote", output, w + "x" + h, Date.now() - t0, "ms");
