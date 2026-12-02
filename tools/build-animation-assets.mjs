// 从本机 Terraria 安装导出动画附图。用法见 docs/27。
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import xnb from './xnb2png.cjs';

const [images, out = fileURLToPath(new URL('../client/assets', import.meta.url))] = process.argv.slice(2);
if (!images) {
  console.error('用法：node tools/build-animation-assets.mjs <Terraria/Content/Images> [输出资源目录]');
  process.exit(1);
}
const sheets = [
  ['Extra_181.xnb', 'extra/181.png', 420, 368],
  ['Flame_15.xnb', 'flames/15.png', 864, 324],
].map(([file, target, w, h]) => {
  const source = xnb.decode(join(images, file));
  if (source.w !== w || source.h !== h) throw new Error(file + ' 尺寸与 Terraria 1.4.6.1n 参考图集不同');
  return { path: join(out, target), png: xnb.encodePNG(w, h, source.rgba), w, h };
});
for (const { path, png, w, h } of sheets) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, png);
  console.log(path + ' ' + w + '×' + h);
}
