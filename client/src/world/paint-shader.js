// 油漆像素调制：Terraria TileShader.cso 的 1:1 移植。
//
// 为什么不是「乘色」：客户端把 tile/wall 贴图 bake 进 RenderTarget 时，用
// WorldGen.paintColor 选 technique pass，再由 shader 按【通道排序槽】重排像素：
// 红漆 = (hi, lo, lo)，绿漆 = (lo, hi, lo)，黄漆 = (hi, hi, lo)，青漆 = (lo, hi, hi)……
// 所以一张灰石头涂红漆是「红亮/绿暗/蓝暗」，而 multiply 会得到「暗红」。两者完全不同。
//
// 公式来源：_analysis/ref/Open-Terraria/src/world/Paint.ts（对 TileShader.cso 反汇编逐指令译出，
// 见该文件 129-302 行）。客户端侧映射 = Main.ConvertPaintIdToTileShaderIndex
// （terraria1461n/Terraria/Main.cs:60296-60315）：
//   shader index: 31→0；30 且墙→43；>=28→id+12；特判组（草/树）1..12→id+27；其余 id→id。
// 注意反汇编里的 “PassN” = index+1，所以特判组是 Pass29-40。
// 特判组（按 hue/sat 逐像素门控）在 applyPaintTintSpecial 里，设置表见 paint-settings.js。

const fr32 = Math.fround;

/** UNORM 写回：clamp → ×255 最近偶取整（与渲染目标 8bit 量化一致） */
function unorm8(x) {
  const c = (x < 0 ? 0 : x > 1 ? 1 : x) * 255;
  const fl = Math.floor(c), d = c - fl;
  return d < 0.5 ? fl : d > 0.5 ? fl + 1 : fl + (fl % 2 === 0 ? 0 : 1);
}

/**
 * 单像素油漆调制。
 * @param {number} r 0..255
 * @param {number} paint 0..30（0/31 恒等）
 * @param {boolean} isWall 墙走负相墙档（Pass44）
 * @returns {[number,number,number]}
 */
export function applyPaintTint(r, g, b, paint, isWall = false) {
  if (paint <= 0 || paint > 30) return [r, g, b];
  const rf = fr32(r / 255), gf = fr32(g / 255), bf = fr32(b / 255);
  const mMax = Math.max(rf, gf);
  const mMin = Math.min(gf, rf);
  const hi = mMax >= bf ? mMax : bf;         // max3
  const midS = mMax >= bf ? bf : mMax;       // min(max(r,g), b)
  const lo = Math.min(midS, mMin);           // min3
  const sum = fr32(hi + lo);
  const avgS = fr32(sum * fr32(0.5));
  const lowD = fr32(lo * fr32(0.4));
  const avgD = fr32(fr32(lowD + hi) * fr32(0.5));

  switch (paint) {
    case 1: return [unorm8(hi), unorm8(lo), unorm8(lo)];
    case 2: return [unorm8(hi), unorm8(avgS), unorm8(lo)];
    case 3: return [unorm8(hi), unorm8(hi), unorm8(lo)];
    case 4: return [unorm8(avgS), unorm8(hi), unorm8(lo)];
    case 5: return [unorm8(lo), unorm8(hi), unorm8(lo)];
    case 6: return [unorm8(lo), unorm8(hi), unorm8(avgS)];
    case 7: return [unorm8(lo), unorm8(hi), unorm8(hi)];
    case 8: return [unorm8(lo), unorm8(avgS), unorm8(hi)];
    case 9: return [unorm8(lo), unorm8(lo), unorm8(hi)];
    case 10: return [unorm8(avgS), unorm8(lo), unorm8(hi)];
    case 11: return [unorm8(hi), unorm8(lo), unorm8(hi)];
    case 12: return [unorm8(hi), unorm8(lo), unorm8(avgS)];
    case 13: return [unorm8(hi), unorm8(lowD), unorm8(lowD)];
    case 14: return [unorm8(hi), unorm8(avgD), unorm8(lowD)];
    case 15: return [unorm8(hi), unorm8(hi), unorm8(lowD)];
    case 16: return [unorm8(avgD), unorm8(hi), unorm8(lowD)];
    case 17: return [unorm8(lowD), unorm8(hi), unorm8(lowD)];
    case 18: return [unorm8(lowD), unorm8(hi), unorm8(avgD)];
    case 19: return [unorm8(lowD), unorm8(hi), unorm8(hi)];
    case 20: return [unorm8(lowD), unorm8(avgD), unorm8(hi)];
    case 21: return [unorm8(lowD), unorm8(lowD), unorm8(hi)];
    case 22: return [unorm8(avgD), unorm8(lowD), unorm8(hi)];
    case 23: return [unorm8(hi), unorm8(lowD), unorm8(hi)];
    case 24: return [unorm8(hi), unorm8(lowD), unorm8(avgD)];
    case 25: { const v = unorm8(fr32(sum * fr32(0.15))); return [v, v, v]; }
    case 26: {
      const A = fr32(fr32(fr32(hi * 7) + fr32(lo * 3)) * fr32(0.1));
      const B = fr32(fr32(sum * -0.5) + 2);
      const v = unorm8(fr32(A * B));
      return [v, v, v];
    }
    case 27: { const v = unorm8(avgS); return [v, v, v]; }
    case 28: return [unorm8(hi), unorm8(fr32(hi * fr32(0.7))), unorm8(fr32(hi * fr32(0.49)))];
    case 29: { const v = unorm8(fr32(sum * fr32(0.025))); return [v, v, v]; }
    case 30: {
      if (isWall) {
        const w = (c) => unorm8(Math.max(hi === 0 ? fr32(c + c) : fr32(fr32(0.75) + fr32(c * -2)), 0));
        return [w(rf), w(gf), w(bf)];
      }
      // 纯黑像素（hi==0）保持黑：否则贴图的透明边/描线会反白
      return [
        hi === 0 ? r : unorm8(fr32(1 - rf)),
        hi === 0 ? g : unorm8(fr32(1 - gf)),
        hi === 0 ? b : unorm8(fr32(1 - bf)),
      ];
    }
    default: return [r, g, b];
  }
}

/** 在一张已解出的 ImageData 上就地施加油漆（alpha 不动）。 */
export function tintImageData(imgData, paint, isWall = false) {
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const c = applyPaintTint(d[i], d[i + 1], d[i + 2], paint, isWall);
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
  }
}
/**
 * 特判组（草地/树冠/棕榈）油漆调制：shader index 28-39（= Pass29-40）的 1:1 移植。
 *
 * 与普通组的区别：普通组直接按槽位重排通道；这一组先把像素转 HSV，只有色相/饱和度落进
 * 该类型的窗口才上色，否则【原样返回】——所以红漆刷草地只把草叶染红、泥土保持不变。
 * 窗口参数（c0..c5）由 C# 侧运行时 SetValue，来源是 TreePaintSystemData 的设置表。
 *
 * 语义要点（逐指令对应 Pass29，反汇编见 tools/out-TileShader-all.txt）：
 *  - 灰度像素 Δ=0 → 色相/饱和度都记 0（cmp -r1 判据）；
 *  - 色相是 HSV 六扇区，x6 后 frc；加 hueTestOffset 后按【带符号回绕】取 frc（负侧落在 (-1,0)，
 *    这样窗口可以跨 0 环）；
 *  - 四个门都是闭区间比较（≥0 判据），最后按 invertSpecialGroupResult 取反。
 * 注：13-24（深层）与 25-30 不会进这条分支（Main.cs:60306-60309 先拦 >=28）。
 */
export function applyPaintTintSpecial(r, g, b, paint, settings) {
  if (paint < 1 || paint > 12 || !settings) return applyPaintTint(r, g, b, paint);
  const rf = fr32(r / 255), gf = fr32(g / 255), bf = fr32(b / 255);
  const lo = Math.min(rf, gf, bf);
  const hi = Math.max(rf, gf, bf);
  const delta = fr32(hi - lo);
  let hue = 0, sat = 0;                       // Δ=0（灰度）时色相与饱和度都记 0
  if (delta !== 0) {
    const invD = fr32(1 / delta);
    const secR = fr32(fr32(fr32(gf - bf) * invD) + 6);   // (g-b)/Δ + 6
    const secG = fr32(fr32(fr32(bf - rf) * invD) + 2);   // (b-r)/Δ + 2
    const secB = fr32(fr32(fr32(rf - gf) * invD) + 4);   // (r-g)/Δ + 4
    const hue6 = Math.max(
      bf >= hi ? secB : 0,
      Math.max(gf >= hi ? secG : 0, rf >= hi ? secR : 0),
    );
    const t = fr32(hue6 * fr32(1 / 6));
    hue = fr32(t - Math.floor(t));            // frc
    sat = fr32(delta * fr32(1 / hi));         // Δ/hi
  }
  const off = fr32(hue + settings.hueTestOffset);
  // 带符号回绕的 frc：≥0 走 frc(x)，<0 走 -frc(|x|)（映射到 (-1,0)，使窗口可跨 0）
  const huep = off >= 0
    ? fr32(off - Math.floor(off))
    : -fr32(Math.abs(off) - Math.floor(Math.abs(off)));
  const match = fr32(huep - settings.minHue) >= 0 && fr32(settings.maxHue - huep) >= 0
    && fr32(sat - settings.minSat) >= 0 && fr32(settings.maxSat - sat) >= 0;
  const apply = settings.invert ? !match : match;
  return apply ? applyPaintTint(r, g, b, paint) : [r, g, b];
}

/** 特判组版本的就地上漆（每像素都要过 HSV 门，比普通组慢一点，只在被漆草/树上用）。 */
export function tintImageDataSpecial(imgData, paint, settings) {
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const c = applyPaintTintSpecial(d[i], d[i + 1], d[i + 2], paint, settings);
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
  }
}
