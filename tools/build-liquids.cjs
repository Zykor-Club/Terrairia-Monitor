// 从 Terraria 内容包抽取液体贴图：
//   Images/Liquid_<n>.xnb      -> client/assets/liquid/<n>.png       （TileDrawing.cs:4541 非斜坡）
//   Images/LiquidSlope_<n>.xnb -> client/assets/liquid-slope/<n>.png （:4548 斜坡裁切，宽 88 = 4 个 18px 格 + 16）
// n = 0 水 / 1 岩浆 / 11 蜂蜜 / 14 微光（LiquidRenderer.DEFAULT_OPACITY 同一套编号）。
// 用法: node tools/build-liquids.cjs [--force]
const fs = require('fs');
const path = require('path');
const { decode, encodePNG } = require('./xnb2png.cjs');

const SRC = process.env.TERRARIA_IMAGES || 'D:/Steam/steamapps/common/Terraria/Content/Images';
const KINDS = [
  { file: 'Liquid_', dir: path.resolve(__dirname, '../client/assets/liquid') },
  { file: 'LiquidSlope_', dir: path.resolve(__dirname, '../client/assets/liquid-slope') },
];
const IDS = [0, 1, 11, 14];

const args = process.argv.slice(2);
const force = args.includes('--force');

let ok = 0, skip = 0, fail = 0;
const t0 = Date.now();
for (const k of KINDS) {
  fs.mkdirSync(k.dir, { recursive: true });
  for (const id of IDS) {
    const src = path.join(SRC, k.file + id + '.xnb');
    const dst = path.join(k.dir, id + '.png');
    if (!fs.existsSync(src)) { fail++; console.log('miss', k.file + id); continue; }
    if (!force && fs.existsSync(dst)) { skip++; continue; }
    try {
      const img = decode(src);
      fs.writeFileSync(dst, encodePNG(img.w, img.h, img.rgba));
      ok++;
      console.log(k.file + id, img.w + 'x' + img.h);
    } catch (e) { fail++; console.log('fail', k.file + id, e.message); }
  }
}
console.log('liquids ok=' + ok + ' skip=' + skip + ' fail=' + fail + ' ' + (Date.now() - t0) + 'ms');