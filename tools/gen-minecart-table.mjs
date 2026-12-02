// 从反编译源码 Terraria/Minecart.cs 的 Initialize 区段机械抽出轨道表，
// 生成 client/src/world/minecart-table.js。只在源码升级时重跑：
//   node tools/gen-minecart-table.mjs "<...>/_analysis/decompiled/terraria1461n/Terraria/Minecart.cs"
// 支持的语句形态仅限这一段用到的：num++、数组赋值、单层 for 循环（含 array.Length 上界）。
import fs from "node:fs";

const SRC = process.argv[2];
const OUT = process.argv[3] || "client/src/world/minecart-table.js";
const lines = fs.readFileSync(SRC, "utf8").split(/\r?\n/);
const start = lines.findIndex((l) => l.includes("_tileHeight = new int[36][]"));
const end = lines.findIndex((l, i) => i > start && l.includes("for (int num20 = 0;"));
if (start < 0 || end < 0) throw new Error("定位失败 " + start + " " + end);
const body = lines.slice(start, end).map((l) => l.trim());

const LEFT = new Array(36).fill(null), RIGHT = new Array(36).fill(null), TRACK = new Array(36).fill(0);
const POS = new Array(40).fill(null);
const H = Array.from({ length: 36 }, () => new Array(8).fill(5));
let cur = 0;

const evalExpr = (e, vars) => {
  let s = e.trim().replace(/f$/g, "").replace(/;/g, "");
  for (const [k, v] of Object.entries(vars)) s = s.replace(new RegExp("\\b" + k + "\\b", "g"), String(v));
  s = s.replace(/\bnum\b/g, String(cur));
  if (!/^[-+*() 0-9]+$/.test(s)) throw new Error("不支持的表达式: " + e + " -> " + s);
  return Function("return (" + s + ")")();
};
const idx = (tok, vars) => {
  if (tok === "num") return cur;
  if (/^\d+$/.test(tok)) return +tok;
  if (tok in vars) return vars[tok];
  throw new Error("未知索引 " + tok);
};

function applyLine(l, vars) {
  let m;
  if (l.startsWith("for (")) return;
  if (l === "num++;") { cur++; return; }
  if (/^int num = 0;$/.test(l)) { cur = 0; return; }
  if (/^_tileHeight = new int\[36\]\[\];$/.test(l) || /^_texturePosition = new Vector2\[40\];$/.test(l)) return;
  if (/^int\[\] array = new int\[8\];$/.test(l) || /^_tileHeight\[i\] = array;$/.test(l) || /^array\[j\] = 5;$/.test(l)) return;
  if ((m = l.match(/^_leftSideConnection\[(\w+)\] = (-?\d+);$/))) { LEFT[idx(m[1], vars)] = +m[2]; return; }
  if ((m = l.match(/^_rightSideConnection\[(\w+)\] = (-?\d+);$/))) { RIGHT[idx(m[1], vars)] = +m[2]; return; }
  if ((m = l.match(/^_trackType\[(\w+)\] = (\d+);$/))) { TRACK[idx(m[1], vars)] = +m[2]; return; }
  if (/^_boostLeft\[\w+\] = (true|false);$/.test(l)) return;
  if ((m = l.match(/^_texturePosition\[(\w+)\] = new Vector2\(([^,]+), ([^)]+)\);$/))) {
    POS[idx(m[1], vars)] = [evalExpr(m[2], vars), evalExpr(m[3], vars)]; return;
  }
  if ((m = l.match(/^_tileHeight\[(\w+)\]\[(\w+)\] = (.+);$/))) {
    H[idx(m[1], vars)][idx(m[2], vars)] = evalExpr(m[3], vars); return;
  }
  throw new Error("未处理的语句: " + l);
}

let i = 0;
while (i < body.length) {
  const l = body[i];
  if (!l || l === "{" || l === "}") { i++; continue; }
  const m = l.match(/^for \(int (\w+) = (-?\d+); \1 < (\d+|array\.Length); \1\+\+\)$/);
  if (m) {
    const [, name, a, b0] = m;
    const b = b0 === "array.Length" ? 8 : +b0;
    let bodyLines = [];
    if (body[i + 1] === "{") {
      let j = i + 2, depth = 1;
      while (j < body.length && depth > 0) {
        if (body[j] === "{") depth++;
        else if (body[j] === "}") { depth--; if (depth === 0) break; }
        else bodyLines.push(body[j]);
        j++;
      }
      i = j + 1;
    } else { bodyLines = [body[i + 1]]; i += 2; }
    for (let v = +a; v < b; v++) for (const bl of bodyLines) applyLine(bl, { ...{}, [name]: v });
    continue;
  }
  applyLine(l, {});
  i++;
}

for (const row of H) for (let k = 0; k < row.length; k++) if (row[k] >= 0) row[k] = (8 - row[k]) * 2;
const GRID = POS.map((p) => (p ? [Math.round(p[0] * 18), Math.round(p[1] * 18)] : [0, 0]));

for (let f = 0; f < 36; f++) {
  if (LEFT[f] === null || RIGHT[f] === null) throw new Error("连接表缺帧 " + f);
}

const fmt = (arr) => "[" + arr.join(", ") + "]";
const rows = GRID.map((g) => "  [" + g[0] + ", " + g[1] + "]").join(",\n");
const hs = H.map((r) => "  " + fmt(r)).join(",\n");
const out = `// 由 tools/gen-minecart-table.mjs 从 Terraria/Minecart.cs 生成，勿手改。
// 语义见 Terraria/Minecart.cs:83-85（连接值）、:87（轨道类型）、:109-435（表）、:437-447（高度收尾变换）。
export const GRID = [
${rows},
];
export const LEFT = ${fmt(LEFT)};
export const RIGHT = ${fmt(RIGHT)};
export const TRACK = ${fmt(TRACK)};
// 每帧 8 列轨道表面高度；负数哨兵：-1 无轨道、-2 弹力段、-4 端点。见 Minecart.cs:437-447。
export const HEIGHT = [
${hs},
];
`;
fs.writeFileSync(OUT, out);
console.log("wrote " + OUT + " (" + out.length + " bytes)");
