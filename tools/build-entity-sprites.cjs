// 实体贴图批量转换：NPC_<id>.xnb / Projectile_<id>.xnb / Item_<id>.xnb -> client/assets/{npc,projectile,item}/<id>.png
// 用法：node tools/build-entity-sprites.cjs [--only=npc,projectile,item] [--force]
const fs = require("fs");
const path = require("path");
const { decode, encodePNG } = require("./xnb2png.cjs");

const SRC = process.env.TERRARIA_IMAGES || "D:/Steam/steamapps/common/Terraria/Content/Images";
const ROOT = path.resolve(__dirname, "..", "client", "assets");
const KINDS = { npc: "NPC_", projectile: "Projectile_", item: "Item_" };

const argv = process.argv.slice(2);
const getArg = (k) => { const a = argv.find((s) => s.startsWith("--" + k + "=")); return a ? a.slice(k.length + 3) : null; };
const only = (getArg("only") || "npc,projectile").split(",").map((s) => s.trim()).filter(Boolean);
const force = argv.includes("--force");

let files = 0, made = 0, skip = 0, failed = 0, bytes = 0;
const fails = [];
const t0 = Date.now();

for (const kind of only) {
  const prefix = KINDS[kind];
  if (!prefix) throw new Error("未知类型 " + kind);
  const outDir = path.join(ROOT, kind);
  fs.mkdirSync(outDir, { recursive: true });
  const re = new RegExp("^" + prefix.replace("_", "\\_") + "(\\d+)\\.xnb$");
  const names = fs.readdirSync(SRC).filter((n) => re.test(n));
  names.sort((a, b) => Number(a.match(re)[1]) - Number(b.match(re)[1]));
  for (const name of names) {
    const id = name.match(re)[1];
    const out = path.join(outDir, id + ".png");
    files++;
    if (!force && fs.existsSync(out)) { skip++; continue; }
    try {
      const tex = decode(path.join(SRC, name));
      const png = encodePNG(tex.w, tex.h, tex.rgba);
      fs.writeFileSync(out, png);
      made++; bytes += png.length;
    } catch (e) {
      failed++; fails.push(kind + "/" + id + ": " + e.message);
    }
  }
  console.log(kind + ": 扫到 " + names.length + " 个文件");
}

console.log(JSON.stringify({ files, made, skip, failed, bytes, ms: Date.now() - t0 }));
if (fails.length) { console.log("失败样例：" + fails.slice(0, 12).join(" | ")); }