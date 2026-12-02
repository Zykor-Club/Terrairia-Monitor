// 从 Terraria 内容包抽取背景层贴图：Images/Background_<n>.xnb -> client/assets/background/<n>.png
// 客户端按群系挑背景（Main.cs:57975-58060），我们只抽会用到的那些。
// 用法: node tools/build-backgrounds.cjs [--only=1,3,5] [--force]
const fs = require('fs');
const path = require('path');
const { decode, encodePNG } = require('./xnb2png.cjs');

const SRC = process.env.TERRARIA_IMAGES || 'D:/Steam/steamapps/common/Terraria/Content/Images';
const OUT = path.join(__dirname, '..', 'client', 'assets', 'background');
// 地表远景层各群系的默认变体（WorldGen.setBG 的 default 分支）：
//   森林 山{7,8} 树{9,10,11} · 腐化 山{23,22} 树{12,13,14} · 猩红 山{24,42} 树{43,44,45}
//   神圣 山{7,8} 树{29,30,31} · 丛林 山{7,8} 树{15,16,17} · 雪地 山{35,36} 树{37,38,39}
//   沙漠 山{24,25} 树{21,20} · 蘑菇 树{46,47,48} · 海洋 山{28}
// 另外保留 1/3/5/6/14/19/31/32 给旧的低缩放群系缩略图用。
const IDS = [1, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 19, 20, 21, 22, 23, 24, 25, 28, 29, 30, 31, 32, 35, 36, 37, 38, 39, 42, 43, 44, 45, 46, 47, 48];

const args = process.argv.slice(2);
const onlyArg = args.find(a => a.startsWith('--only='));
const force = args.includes('--force');
const ids = onlyArg ? onlyArg.slice(7).split(',').map(s => parseInt(s.trim(), 10)).filter(n => Number.isFinite(n)) : IDS;

fs.mkdirSync(OUT, { recursive: true });
let ok = 0, fail = 0, bytes = 0;
const t0 = Date.now();
for (const id of ids) {
  const src = path.join(SRC, 'Background_' + id + '.xnb');
  const dst = path.join(OUT, id + '.png');
  if (!force && fs.existsSync(dst)) { console.log('skip', id); continue; }
  if (!fs.existsSync(src)) { console.log('miss', src); fail++; continue; }
  try {
    const t = decode(src);
    const png = encodePNG(t.w, t.h, t.rgba);
    fs.writeFileSync(dst, png);
    bytes += png.length; ok++;
    console.log('ok', id, t.w + 'x' + t.h, png.length + 'B');
  } catch (e) {
    console.log('fail', id, e.message.slice(0, 80)); fail++;
  }
}
console.log('done', ok, 'fail', fail, 'bytes', bytes, 'ms', Date.now() - t0);
console.log('out', OUT);