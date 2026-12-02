// 从 Terraria 内容包抽取云贴图：Images/Cloud_<n>.xnb -> client/assets/cloud/<n>.png
// 用法: node tools/build-clouds.cjs [--force] [--only=0,1,2]
const fs = require('fs');
const path = require('path');
const { decode, encodePNG } = require('./xnb2png.cjs');

const SRC = process.env.TERRARIA_IMAGES || 'D:/Steam/steamapps/common/Terraria/Content/Images';
const OUT = path.resolve(__dirname, '../client/assets/cloud');
const COUNT = 42;   // TextureAssets.Cloud 在 AssetInitializer.cs:463 按 Images/Cloud_<n> 加载

const args = process.argv.slice(2);
const force = args.includes('--force');
const onlyArg = args.find((a) => a.startsWith('--only='));
const only = onlyArg ? new Set(onlyArg.slice(7).split(',').map(Number)) : null;
fs.mkdirSync(OUT, { recursive: true });

let ok = 0, skip = 0, fail = 0;
const t0 = Date.now();
for (let id = 0; id < COUNT; id++) {
  if (only && !only.has(id)) continue;
  const dst = path.join(OUT, id + '.png');
  const src = path.join(SRC, 'Cloud_' + id + '.xnb');
  if (!fs.existsSync(src)) { fail++; console.log('miss', id); continue; }
  if (!force && fs.existsSync(dst)) { skip++; continue; }
  try {
    const img = decode(src);
    fs.writeFileSync(dst, encodePNG(img.w, img.h, img.rgba));
    ok++;
  } catch (e) { fail++; console.log('fail', id, e.message); }
}
console.log('clouds ok=' + ok + ' skip=' + skip + ' fail=' + fail + ' ' + (Date.now() - t0) + 'ms');