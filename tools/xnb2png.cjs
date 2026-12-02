// XNB -> PNG（Terraria Content/Images 专用）
// 依赖 xnbcli 的 Lzx.js / BufferReader.js（LGPL + Ms-PL，见其文件头），不装任何 npm 包。
const fs = require("fs");
const os = require("os");
const path = require("path");
const { deflateSync } = require("zlib");
const Lzx = require("./xnbcli/xnbcli-master/app/Presser/Lzx");
const BufferReader = require("./xnbcli/xnbcli-master/app/BufferReader");

class R {
  constructor(buf) { this.b = buf; this.p = 0; }
  readByte() { return this.b[this.p++]; }
  seek(n) { this.p += n; }
  u32() { const v = this.b.readUInt32LE(this.p); this.p += 4; return v; }
  i32() { const v = this.b.readInt32LE(this.p); this.p += 4; return v; }
  str() { const n = this.read7Bit(); const s = this.b.toString("utf8", this.p, this.p + n); this.p += n; return s; }
  read7Bit() { let r = 0, sh = 0, v; do { v = this.b[this.p++]; r |= (v & 0x7f) << sh; sh += 7; } while (v & 0x80); return r; }
  bytes(n) { const s = this.b.subarray(this.p, this.p + n); this.p += n; return s; }
}

function decompressLzx(payload) {
  const tmp = path.join(os.tmpdir(), "xnb-" + process.pid + "-" + Date.now() + ".bin");
  fs.writeFileSync(tmp, payload);
  try {
    const buf = new BufferReader(tmp);
    const lzx = new Lzx(16);
    const parts = [];
    const totalBytes = payload.length;
    let consumed = 0;
    while (consumed < totalBytes) {
      const flag = buf.readByte();
      let frameSize, blockSize;
      if (flag === 0xff) { frameSize = buf.readLZXInt16(); blockSize = buf.readLZXInt16(); consumed += 5; }
      else { buf.seek(-1); blockSize = buf.readLZXInt16(); frameSize = 0x8000; consumed += 2; }
      if (!blockSize || !frameSize) break;
      parts.push(Buffer.from(lzx.decompress(buf, frameSize, blockSize)));
      consumed += blockSize;
    }
    return Buffer.concat(parts);
  } finally { try { fs.unlinkSync(tmp); } catch {} }
}

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(w, h, rgba) {
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (stride + 1)] = 0; rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride); }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

// 解出 XNB 的“内容体”（处理 LZX 压缩），供非贴图资源（Effect 等）使用。
function readBody(file) {
  const raw = fs.readFileSync(file);
  if (raw.toString("ascii", 0, 3) !== "XNB") throw new Error("not xnb");
  const flags = raw[5];
  let p = 6;
  raw.readUInt32LE(p); p += 4;
  if (flags & 0x80) {
    const dsize = raw.readUInt32LE(p); p += 4;
    const body = decompressLzx(raw.subarray(p));
    if (body.length < dsize) throw new Error("decompress short: " + body.length + " < " + dsize);
    return body.subarray(0, dsize);
  }
  if (flags & 0x40) throw new Error("LZ4 xnb not supported");
  return raw.subarray(p);
}

function decode(file) {
  const raw = fs.readFileSync(file);
  if (raw.toString("ascii", 0, 3) !== "XNB") throw new Error("not xnb");
  const flags = raw[5];
  let p = 6;
  raw.readUInt32LE(p); p += 4;
  let body;
  if (flags & 0x80) {
    const dsize = raw.readUInt32LE(p); p += 4;
    body = decompressLzx(raw.subarray(p));
    if (body.length < dsize) throw new Error("decompress short: " + body.length + " < " + dsize);
    body = body.subarray(0, dsize);
  } else if (flags & 0x40) {
    throw new Error("LZ4 xnb not supported");
  } else {
    body = raw.subarray(p);
  }
  const r = new R(body);
  const readerCount = r.read7Bit();
  for (let i = 0; i < readerCount; i++) { r.str(); r.i32(); }
  const shared = r.read7Bit();
  if (shared !== 0) throw new Error("shared resources unsupported: " + shared);
  r.read7Bit();
  const format = r.i32();
  const w = r.u32(), h = r.u32(), mip = r.u32();
  const dataSize = r.u32();
  const data = Buffer.from(r.bytes(dataSize));
  if (format !== 0) throw new Error("texture format " + format + " (DXT) 暂不支持");
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a > 0) { const inv = 255 / a; data[i] = Math.min(255, Math.ceil(data[i] * inv)); data[i+1] = Math.min(255, Math.ceil(data[i+1] * inv)); data[i+2] = Math.min(255, Math.ceil(data[i+2] * inv)); }
  }
  return { w, h, mip, rgba: data };
}

if (require.main === module) {
  const [inFile, outFile] = process.argv.slice(2);
  const tex = decode(inFile);
  fs.writeFileSync(outFile, encodePNG(tex.w, tex.h, tex.rgba));
  console.log(path.basename(inFile), tex.w + "x" + tex.h, "mip", tex.mip);
}
module.exports = { decode, encodePNG, readBody };
