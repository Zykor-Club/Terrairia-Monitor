// 微光（Shimmer）逐格着色参数：Terraria 1.4.6.1 LiquidRenderer.cs:683-808 的机械移植。
// 只负责「算颜色/帧号」，不碰绘制；tex.js 拿它给液体精灵上色并叠 sparkle 层。
//
// 时间基准：原版 Main.timeForVisualEffects 每 tick +1（Main.cs:17422，216000 归零），
// 60 tick = 1 s，所以 visualTicks(now) 就是「秒 × 60」。

const TWO_PI = Math.PI * 2;

/** 秒 → 原版 timeForVisualEffects 计数（60/s，按原版 216000 回绕）。 */
export function visualTicks(nowMs, offsetTicks = 0) {
  const t = (nowMs * 60) / 1000 + offsetTicks;
  return ((t % 216000) + 216000) % 216000;
}

/** LiquidRenderer.cs:762 —— 沿「x + y/6」方向的行波，波长 10 格，360 tick 走一圈。 */
export function shimmerWave(x, y, ticks) {
  return Math.sin(((x + y / 6) / 10 - ticks / 360) * TWO_PI);
}

/** LiquidRenderer.cs:804 —— 底色在两个常量间按波插值：浅紫 ↔ 白。返回 0..255 的 [r,g,b]（可含小数）。 */
export function shimmerBaseColor(x, y, ticks) {
  const w = shimmerWave(x, y, ticks);
  const t = 0.1 + w * 0.4;
  return [
    165 + (205 - 165) * t,
    130 + (205 - 130) * t,
    238 + (255 - 238) * t,
  ];
}

/** Main.hslToRgb（Main.cs:49211）的移植：h 为任意实数（内部回绕），s/l ∈ 0..1。 */
export function hslToRgb(h, s, l) {
  let r;
  let g;
  let b;
  if (s === 0) {
    r = g = b = Math.round(l * 255);
  } else {
    const hue = h;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const t = 2 * l - q;
    r = Math.round(hue2rgb(hue + 1 / 3, t, q) * 255);
    g = Math.round(hue2rgb(hue, t, q) * 255);
    b = Math.round(hue2rgb(hue - 1 / 3, t, q) * 255);
  }
  return [r, g, b];
}

function hue2rgb(c, t1, t2) {
  let v = c;
  if (v < 0) v++;
  if (v > 1) v--;
  if (6 * v < 1) return t1 + (t2 - t1) * 6 * v;
  if (2 * v < 1) return t2;
  if (3 * v < 2) return t1 + (t2 - t1) * (2 / 3 - v) * 6;
  return t1;
}

/** LiquidRenderer.cs:774 —— sparkle 的不透明度；top 表示「表面那层」固定 0.5。 */
export function shimmerGlitterOpacity(top, x, y, ticks) {
  if (top) return 0.5;
  const wave = Math.sin(((x + y / 6) / 10 - ticks / 360) * TWO_PI);
  const a = remap(wave, -0.5, 1, 0, 0.35);
  const b = Math.sin(simpleWhiteNoise(x, y) / 10 + ticks / 180);
  return remap(a * b, 0, 0.5, 0, 1);
}

/** LiquidRenderer.cs:767 —— sparkle 的颜色：色相沿「x + y/6 + T/30」滚动。 */
export function shimmerGlitterColor(top, x, y, ticks) {
  const h = (((x + y / 6 + ticks / 30) / 6) % 1 + 1) % 1;
  const [r, g, b] = hslToRgb(h, 1, 0.5);
  const a = shimmerGlitterOpacity(top, x, y, ticks);
  return [r, g, b, a];
}

/** LiquidRenderer.cs:792 —— sparkle 图集帧号 0..15（源矩形再 +48 横向、+80*frame 纵向）。 */
export function shimmerFrame(top, x, y, ticks) {
  const px = x + 0.5;
  const py = y + 0.5;
  let n = (px + py / 6) / 10 - ticks / 360;
  if (!top) n += px + py;
  return (((Math.trunc(n) % 16) + 16) % 16);
}

/** LiquidRenderer.cs:785 SimpleWhiteNoise：原版是 uint 乘法，JS 用 Math.imul 保持 32 位语义。 */
export function simpleWhiteNoise(x, y) {
  let nx = Math.imul(36469, x & 0xffff) + (x >>> 16);
  let ny = Math.imul(18012, y & 0xffff) + (y >>> 16);
  nx >>>= 0;
  ny >>>= 0;
  return (((nx << 16) >>> 0) + ny) >>> 0;
}

function remap(v, from1, to1, from2, to2) {
  return ((v - from1) / (to1 - from1)) * (to2 - from2) + from2;
}

/** 调色帮手：把 0..255 的 [r,g,b] 变成 css rgba()，alpha 再乘 gain。 */
export function cssColor(rgb, gain = 1, alpha = 1) {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * gain)));
  return 'rgba(' + c(rgb[0]) + ',' + c(rgb[1]) + ',' + c(rgb[2]) + ',' + Math.max(0, Math.min(1, alpha)) + ')';
}
