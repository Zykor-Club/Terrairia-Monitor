
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HERE, 'out-tileframe-1461.json');
const OUT = path.join(HERE, '..', 'client', 'src', 'world', 'framing-program.js');
const j = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const out = [
  '// 自动生成，勿手改：node tools/gen-framing-program.mjs',
  '// 源：WorldGen.cs:82050-85461 的 TileFrameCosmetic 内层 switch 转译（extract-tileframe-1461.mjs）',
  'export const REGION = ' + JSON.stringify(j.region) + ';',
  'export const PROGRAM = ' + JSON.stringify(j.program) + ';',
  '',
];
fs.writeFileSync(OUT, out.join('\n'));
console.log('written', OUT, out.join('\n').length);
