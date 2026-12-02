// 一键从本机 Terraria 安装生成 client/assets/ 全部贴图。
// 用法：node tools/build-assets.mjs [<Terraria>/Content/Images]
//      或先设置环境变量 TERRARIA_IMAGES
//
// 说明：仓库不附带游戏素材（版权属 Re-Logic），必须用自己装的 Terraria 生成。
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DEFAULT_IMAGES = 'D:/Steam/steamapps/common/Terraria/Content/Images';
const images = process.argv[2] || process.env.TERRARIA_IMAGES || DEFAULT_IMAGES;

if (!existsSync(images)) {
  console.error('找不到 Terraria 素材目录：' + images);
  console.error('用法：node tools/build-assets.mjs <Terraria/Content/Images>');
  console.error('或设置环境变量 TERRARIA_IMAGES 指向该目录。');
  process.exit(1);
}

const here = fileURLToPath(new URL('.', import.meta.url));
const steps = [
  ['build-sprites.cjs', []],
  ['build-entity-sprites.cjs', []],
  ['build-liquids.cjs', []],
  ['build-backgrounds.cjs', []],
  ['build-clouds.cjs', []],
  ['build-depth-backgrounds.mjs', [images]],
  ['build-animation-assets.mjs', [images]],
];

console.log('素材目录：' + images);
for (const [file, args] of steps) {
  console.log('\n=== ' + file);
  const r = spawnSync(process.execPath, [here + file, ...args], {
    stdio: 'inherit',
    env: { ...process.env, TERRARIA_IMAGES: images },
  });
  if (r.status !== 0) {
    console.error(file + ' 失败（退出码 ' + r.status + '）');
    process.exit(r.status ?? 1);
  }
}
console.log('\n素材生成完成 → client/assets/');
