// 从 Terraria 内容包抽取泥土/岩洞过渡与默认五层地狱远景。
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import xnb from './xnb2png.cjs';

const source = process.argv[2] ?? 'D:/Steam/steamapps/common/Terraria/Content/Images';
const assets = fileURLToPath(new URL('../client/assets/', import.meta.url));

function extract(input, output) {
  const { w, h, rgba } = xnb.decode(join(source, input));
  writeFileSync(join(assets, output), xnb.encodePNG(w, h, rgba));
  console.log(output, w + '×' + h);
}

for (const id of [2, 4]) extract('Background_' + id + '.xnb', 'background/' + id + '.png');
// AssetInitializer.cs:392–395，资源名含空格，WorldGen.cs:7555–7559 为默认五层。
mkdirSync(join(assets, 'underworld'), { recursive: true });
for (let id = 0; id < 5; id++) extract('Backgrounds/Underworld ' + id + '.xnb', 'underworld/' + id + '.png');
