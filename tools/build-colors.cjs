// 从 Content/Images 的 Tiles_N / Wall_N 生成「每类方块/墙的平均色」表
// 输出：client/src/world/tile-colors.js（ESM，浏览器直接 import）
const fs = require("fs");
const path = require("path");
const { decode } = require("./xnb2png.cjs");
const IMG = "D:\\Steam\\steamapps\\common\\Terraria\\Content\\Images";

function avgColor(tex, region) {
  const { w, h, rgba } = tex;
  const x0 = 0, y0 = 0;
  const x1 = Math.min(w, region ? region : w), y1 = Math.min(h, region ? region : h);
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * 4;
      const a = rgba[i + 3];
      if (a < 8) continue;
      r += rgba[i]; g += rgba[i + 1]; b += rgba[i + 2]; n++;
    }
  }
  if (!n) return null;
  return [(r / n) | 0, (g / n) | 0, (b / n) | 0];
}
const hex = (c) => "#" + c.map(v => v.toString(16).padStart(2, "0")).join("");

function build(prefix) {
  const out = {};
  const files = fs.readdirSync(IMG).filter(f => new RegExp("^" + prefix + "_\\d+\\.xnb$").test(f));
  for (const f of files) {
    const id = parseInt(f.match(/\d+/)[0], 10);
    try {
      const tex = decode(path.join(IMG, f));
      // 取第一格（左上 16×16）代表主色；若全透明则退回整张平均
      let c = avgColor(tex, 16);
      if (!c) c = avgColor(tex, 0);
      if (c) out[id] = hex(c);
    } catch (e) {
      // DXT 等暂不支持的格式直接跳过
    }
  }
  return out;
}

const t0 = Date.now();
const tiles = build("Tiles");
const walls = build("Wall");
const w = (id) => (walls[id] ? "0x" + walls[id].slice(1) : "0x0");

const lines = [];
lines.push("// 自动生成：tools/build-colors.cjs —— 从 Terraria Content/Images 采样每类方块/墙的平均色");
lines.push("// 生成时间 " + new Date().toISOString() + "，来源版本 1.4.6.1");
lines.push("export const TILE_COLORS = {");
for (const k of Object.keys(tiles).map(Number).sort((a, b) => a - b)) lines.push("  " + k + ": " + JSON.stringify(tiles[k]) + ",");
lines.push("};");
lines.push("");
lines.push("export const WALL_COLORS = {");
for (const k of Object.keys(walls).map(Number).sort((a, b) => a - b)) lines.push("  " + k + ": " + JSON.stringify(walls[k]) + ",");
lines.push("};");
lines.push("");
lines.push("function rgb(hexStr) { return [parseInt(hexStr.slice(1,3),16), parseInt(hexStr.slice(3,5),16), parseInt(hexStr.slice(5,7),16)]; }");
lines.push("");
lines.push("const tileCache = new Map();");
lines.push("export function tileRGB(id) {");
lines.push("  let v = tileCache.get(id);");
lines.push("  if (!v) { const s = TILE_COLORS[id]; v = s ? rgb(s) : null; tileCache.set(id, v); }");
lines.push("  return v;");
lines.push("}");
lines.push("");
lines.push("const wallCache = new Map();");
lines.push("export function wallRGB(id) {");
lines.push("  if (!id) return null;");
lines.push("  let v = wallCache.get(id);");
lines.push("  if (!v) { const s = WALL_COLORS[id]; v = s ? rgb(s) : null; wallCache.set(id, v); }");
lines.push("  return v;");
lines.push("}");

fs.writeFileSync(path.join(__dirname, "..", "client", "src", "world", "tile-colors.js"), lines.join("\n") + "\n");
console.log("tiles", Object.keys(tiles).length, "walls", Object.keys(walls).length, "ms", Date.now() - t0);
console.log("sample 0,1,2,57,59:", tiles[0], tiles[1], tiles[2], tiles[57], tiles[59]);
console.log("walls 64,15,187:", walls[64], walls[15], walls[187]);
