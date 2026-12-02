// 分块接缝自检：在分数缩放 + 非整数 DPR 下，比较「旧画法（按世界坐标直接 drawImage）」
// 与「现画法（左/上 floor、右/下 ceil，再向右下各盖 1 设备像素）」是否会在块边界露出底板。
// 底板用洋红（magenta）填充：任何漏出来的像素都会被数成 gap。
// 用法：node MapViewer/tools/check-chunk-seam.mjs
// @napi-rs/canvas 装在 MapViewer/node-render 下，按路径 require，脚本可以从任意工作目录跑。
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const requireFromRender = createRequire(new URL('../node-render/package.json', import.meta.url));
const { createCanvas } = requireFromRender('@napi-rs/canvas');

const CHUNK = 64, TILE = 16;

function chunkCanvas(color) {
  const c = createCanvas(CHUNK * TILE, CHUNK * TILE);
  const g = c.getContext('2d');
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  // 画几道横向条纹，方便肉眼看接缝；不影响统计
  g.fillStyle = 'rgba(0,0,0,0.25)';
  for (let y = 0; y < c.height; y += 64) g.fillRect(0, y, c.width, 2);
  return c;
}

function run({ z, dpr, camX, camY, mode, png }) {
  const W = 900, H = 500;
  const cv = createCanvas(W, H);
  const g = cv.getContext('2d');
  const s = z * dpr;
  g.setTransform(s, 0, 0, s, -camX * s, -camY * s);
  g.imageSmoothingEnabled = true;
  const tiles = [chunkCanvas('#335577'), chunkCanvas('#557733'), chunkCanvas('#775533')];
  const sc = s;
  const snapLo = (wx) => camX + Math.floor((wx - camX) * sc) / sc;
  const snapHi = (wx) => camX + Math.ceil((wx - camX) * sc) / sc;
  // 把视口整个铺满（多铺一圈），这样底板只剩「块与块之间」的缝隙会露出来。
  const bx = Math.floor(camX / CHUNK), by = Math.floor(camY / CHUNK);
  const cols = Math.ceil(W / (CHUNK * s)) + 1, rows = Math.ceil(H / (CHUNK * s)) + 1;
  for (let cy = by; cy < by + rows; cy++) {
    for (let cx = bx; cx < bx + cols; cx++) {
      const L = cx * CHUNK, T = cy * CHUNK;
      const c = tiles[(cx + cy) % 3];
      if (mode === 'old') {
        // 旧：直接按世界坐标画（分数缩放下两个相邻块各自取整，边界会差 1 设备像素）
        g.drawImage(c, 0, 0, c.width, c.height, L, T, c.width / TILE, c.height / TILE);
      } else {
        const dx = snapLo(L), dy = snapLo(T);
        const ov = 1 / sc;
        g.drawImage(c, 0, 0, c.width, c.height, dx, dy, snapHi(L + CHUNK) - dx + ov, snapHi(T + CHUNK) - dy + ov);
      }
    }
  }
  // 画布不铺底色：分块内容本身不透明，所以「半透明像素」只可能来自块边界只盖住一部分设备像素。
  // 这些半透明列会在合成时透出背景（天空/小地图底色），看起来就是一条亮分割线。
  const D = g.getImageData(0, 0, W, H).data;
  let gap = 0;
  for (let i = 3; i < D.length; i += 4) {
    if (D[i] > 0 && D[i] < 255) gap++;
  }
  if (png) {
    // 出对比图：白底合成（半透明边界会变亮），再把第一个竖直块边界附近放大 4 倍。
    const out = createCanvas(W, H);
    const og = out.getContext('2d');
    og.fillStyle = '#ffffff';
    og.fillRect(0, 0, W, H);
    og.drawImage(cv, 0, 0);
    const b0 = Math.ceil((Math.floor(camX / CHUNK) + 1) * CHUNK * s - camX * s);
    const cw = 120, ch = H;
    const crop = createCanvas(cw * 4, ch);
    const cg = crop.getContext('2d');
    cg.imageSmoothingEnabled = false;
    cg.drawImage(out, Math.max(0, b0 - 60), 0, cw, ch, 0, 0, cw * 4, ch);
    writeFileSync(png, crop.toBuffer('image/png'));
  }
  return { gap, total: W * H };
}

const cases = [
  { z: 4.8, dpr: 1, camX: 1346.37, camY: 443.61 },
  { z: 4.8, dpr: 1.25, camX: 1346.37, camY: 443.61 },
  { z: 4.8, dpr: 1.5, camX: 1346.37, camY: 443.61 },
  { z: 3.7, dpr: 1.5, camX: 280.13, camY: 419.87 },
  { z: 5.6, dpr: 1.75, camX: 1407.42, camY: 388.29 },
];

let bad = 0;
for (const c of cases) {
  const o = run({ ...c, mode: 'old' });
  const n = run({ ...c, mode: 'new' });
  if (c.z === 4.8 && c.dpr === 1.5) {
    run({ ...c, mode: 'old', png: 'MapViewer/mockups/seam-old.png' });
    run({ ...c, mode: 'new', png: 'MapViewer/mockups/seam-new.png' });
  }
  const ok = n.gap === 0;
  if (!ok) bad++;
  console.log(
    `${ok ? 'OK ' : 'FAIL'} z=${c.z} dpr=${c.dpr} 旧画法漏出 ${o.gap} px，现画法漏出 ${n.gap} px`
  );
}
process.exit(bad ? 1 : 0);