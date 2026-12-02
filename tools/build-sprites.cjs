// Content/Images 的 Tiles_N / Wall_N -> client/assets/{tiles,walls}/N.png
// 用法：node tools/build-sprites.cjs [--only=0,1,2]
const fs = require("fs");
const path = require("path");
const { decode, encodePNG } = require("./xnb2png.cjs");
const IMG = process.env.TERRARIA_IMAGES || "D:/Steam/steamapps/common/Terraria/Content/Images";
const OUT = path.join(__dirname, "..", "client", "assets");

const only = (process.argv.find(a => a.startsWith("--only=")) || "").slice(7);
const onlySet = only ? new Set(only.split(",").map(Number)) : null;

function run(prefix, dir) {
  fs.mkdirSync(path.join(OUT, dir), { recursive: true });
  const files = fs.readdirSync(IMG).filter(f => f.startsWith(prefix + "_") && f.endsWith(".xnb"));
  const ok = [], fail = [];
  let bytes = 0;
  for (const f of files) {
    const raw = f.slice(prefix.length + 1, -4);
    if (!/^\d+$/.test(raw)) continue;
    const id = parseInt(raw, 10);
    if (onlySet && !onlySet.has(id)) continue;
    const out = path.join(OUT, dir, id + ".png");
    try {
      const tex = decode(path.join(IMG, f));
      const png = encodePNG(tex.w, tex.h, tex.rgba);
      fs.writeFileSync(out, png);
      bytes += png.length;
      ok.push({ id, w: tex.w, h: tex.h });
    } catch (e) { fail.push({ id, err: String(e.message || e) }); }
  }
  return { ok, fail, bytes };
}

const t0 = Date.now();
const t = run("Tiles", "tiles");
const w = run("Wall", "walls");
console.log("tiles", t.ok.length, "fail", t.fail.length, "png MB", (t.bytes / 1048576).toFixed(1));
console.log("walls", w.ok.length, "fail", w.fail.length, "png MB", (w.bytes / 1048576).toFixed(1));
console.log("tile fail sample", t.fail.slice(0, 10));
console.log("wall fail sample", w.fail.slice(0, 10));
const dims = {};
for (const x of t.ok.slice(0, 20)) dims[x.w + "x" + x.h] = (dims[x.w + "x" + x.h] || 0) + 1;
console.log("tile dims sample", dims);
const wdims = {};
for (const x of w.ok.slice(0, 20)) wdims[x.w + "x" + x.h] = (wdims[x.w + "x" + x.h] || 0) + 1;
console.log("wall dims sample", wdims);
const tt = run("Tree_Tops", "treetops");
const tb = run("Tree_Branches", "treebranches");
console.log("treetops", tt.ok.length, "fail", tt.fail.length, "png MB", (tt.bytes / 1048576).toFixed(2));
console.log("treebranches", tb.ok.length, "fail", tb.fail.length, "png MB", (tb.bytes / 1048576).toFixed(2));
console.log("ms", Date.now() - t0);