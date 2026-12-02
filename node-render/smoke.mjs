import { createCanvas, Image } from '@napi-rs/canvas';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const base = 'C:/Users/星梦/Desktop/02_TShock服务器/MapViewer/client/assets/tiles/1.png';
const buf = fs.readFileSync(base);
const img = new Image();
img.src = buf;
console.log('image', img.width, img.height, 'complete', img.complete);
const cv = createCanvas(img.width, img.height);
const ctx = cv.getContext('2d');
ctx.drawImage(img, 0, 0);
fs.writeFileSync('C:/Users/星梦/Desktop/02_TShock服务器/_analysis/smoke-tile1.png', cv.toBuffer('image/png'));
console.log('saved');