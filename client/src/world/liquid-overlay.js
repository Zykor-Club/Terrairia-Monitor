// 前景液体覆盖实体（vanilla: 液体前景那趟在实体之后合成，所以人/怪下水会被染色）
// 做法：在实体层画布上用 source-atop，把液体色只留在已经画出的精灵像素上，
// 不额外铺满整屏、不重复叠加到地形液体上（地形液体在分块里已经画过）。
// 颜色取自 assets/water/{0,1,11,14}.png 的体色；alpha 参考 LiquidRenderer 的 DEFAULT_OPACITY。
import { F_LIQUID_SHIFT, F_SHIMMER } from './wld.js';

// 水 / 岩浆 / 蜂蜜 / 微光
const TINT = [[9, 61, 191], [253, 32, 3], [255, 156, 12], [255, 214, 255]];
// 比格内液体略淡一点：实体本身还有自己的亮度，太浓会看不出是精灵；
// 原版岩浆 0.95 / 水 0.6 在实机上会把人整个吞掉；查看器的目标是「看得出谁在什么液体里」，
// 所以整体取原版的一半左右，染色明显但轮廓仍可辨认
const ALPHA = [0.5, 0.55, 0.5, 0.35];

/**
 * @param {CanvasRenderingContext2D} ctx  实体层画布上下文（设备像素坐标，已 setTransform 单位矩阵）
 * @param {object} world
 * @param {{x:number,y:number}} cam        世界格坐标的视口左上角
 * @param {number} s                       每格设备像素（cam.z * dpr）
 * @param {number[][]} boxes               世界像素包围盒 [x0,y0,x1,y1]
 * @returns {number} 实际填了几格
 */
export function drawLiquidOverlay(ctx, world, cam, s, boxes) {
  if (!world || !world.tiles || !boxes || !boxes.length) return 0;
  const { flags, liquid } = world.tiles;
  const W = world.w, H = world.h;
  let n = 0;
  ctx.save();
  try {
    ctx.globalCompositeOperation = 'source-atop';
    for (const b of boxes) {
      const tx0 = Math.max(0, Math.floor(b[0] / 16));
      const ty0 = Math.max(0, Math.floor(b[1] / 16));
      const tx1 = Math.min(W - 1, Math.floor((b[2] - 0.001) / 16));
      const ty1 = Math.min(H - 1, Math.floor((b[3] - 0.001) / 16));
      for (let tx = tx0; tx <= tx1; tx++) {
        for (let ty = ty0; ty <= ty1; ty++) {
          const i = tx * H + ty;
          if (!liquid[i]) continue;
          const f = flags[i];
          const t = (f & F_SHIMMER) ? 3 : Math.max(0, Math.min(2, ((f >> F_LIQUID_SHIFT) & 3) - 1));
          const c = TINT[t];
          const a = ALPHA[t] * Math.min(1, liquid[i] / 255);
          if (a <= 0.02) continue;
          ctx.fillStyle = 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a.toFixed(3) + ')';
          ctx.fillRect((tx - cam.x) * s, (ty - cam.y) * s, s, s);
          n++;
        }
      }
    }
  } finally {
    ctx.restore();
  }
  return n;
}
