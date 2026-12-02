// 从 Terraria Content/*.xnb 里取出编译好的 DX9 effect（.cso），交给 tools/disasm-fx.mjs 反汇编。
// 用法：node tools/extract-xnb-effect.mjs <in.xnb> <out.cso>
const fs = require("node:fs");
const path = require("node:path");
const { readBody } = require("./xnb2png.cjs");

const [, , inFile, outFile] = process.argv;
if (!inFile || !outFile) { console.error("用法: node tools/extract-xnb-effect.mjs <in.xnb> <out.cso>"); process.exit(2); }
const body = readBody(inFile);
// XNA4 前置头（0xBCF00BCF）或 effect magic（0xFEFF0901）
const a = body.indexOf(Buffer.from([0xCF, 0x0b, 0xf0, 0xbc]));
const b = body.indexOf(Buffer.from([0x01, 0x09, 0xff, 0xfe]));
const start = a >= 0 ? a : b;
if (start < 0) throw new Error("找不到 effect 头");
fs.writeFileSync(outFile, body.subarray(start));
console.log(path.basename(inFile), "body", body.length, "-> effect", body.length - start, "bytes");
