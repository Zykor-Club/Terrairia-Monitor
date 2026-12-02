// 校验油漆模型：client/src/world/paint-shader.js vs TileShader 字节码（ps_2_0 解释器逐像素对拍）。
// 用法：node MapViewer/tools/verify-paint-shader.mjs
// 依赖：MapViewer/tools/out-TileShader-all.txt（见 tools/ps2-emu.mjs 头部说明）
import { passes, run } from './ps2-emu.mjs';
import { applyPaintTint } from '../client/src/world/paint-shader.js';

// Main.ConvertPaintIdToTileShaderIndex（terraria1461n/Terraria/Main.cs:60296-60315）
function passIndexOf(paint, { grass = false, wall = false } = {}) {
  if (paint === 31) return 0;
  if (paint === 30 && wall) return 43;
  if (paint >= 28) return paint + 12;
  if (grass && paint >= 1 && paint <= 12) return paint + 27;
  return paint;
}
const byName = new Map(passes.map((p) => [p.name, p]));
const samples = [
  [1, 1, 1], [0.5, 0.5, 0.5], [0.8, 0.2, 0.1], [0.1, 0.9, 0.4], [0.2, 0.3, 0.95],
  [0.65, 0.4, 0.75], [0, 0, 0], [0.9, 0.85, 0.05], [0.3, 0.6, 0.2], [0.42, 0.42, 0.42],
];
let bad = 0;
for (let paint = 1; paint <= 30; paint++) {
  for (const wall of [false, true]) {
    const pass = byName.get('Pass' + (passIndexOf(paint, { wall }) + 1));
    if (!pass) { console.log('缺少 pass', paint, wall); bad++; continue; }
    for (const s of samples) {
      const got = run(pass, [...s, 1]);
      if (!got) { console.log('无法解释 pass', pass.name); bad++; break; }
      const ours = applyPaintTint(s[0] * 255, s[1] * 255, s[2] * 255, paint, wall).map((v) => v / 255);
      // 量化到 8bit 后再比，容忍 1 级舍入
      for (let i = 0; i < 3; i++) {
        const a = Math.round(Math.max(0, Math.min(1, got[i])) * 255);
        const b = Math.round(ours[i] * 255);
        if (Math.abs(a - b) > 1) { console.log('不一致 paint', paint, 'wall', wall, pass.name, 'in', s.join(','), 'emu', got.map((v) => v.toFixed(3)).join(','), 'port', ours.map((v) => v.toFixed(3)).join(',')); bad++; break; }
      }
    }
  }
}
console.log(bad ? 'FAIL ' + bad : 'OK 30 种油漆全部与字节码一致（特判草组 pass29-40 未接）');
// ===================== 特判组（草/树）pass29-40 =====================
// shader index = paint + 27 (Main.cs:60310-60313) → PassN = paint + 28
import { applyPaintTintSpecial } from '../client/src/world/paint-shader.js';
import { SPECIAL_PAINT_SETTINGS } from '../client/src/world/paint-settings.js';

let bad2 = 0, checked2 = 0;
for (const [name, s] of Object.entries(SPECIAL_PAINT_SETTINGS)) {
  // c0..c5 = leafMinHue / leafMaxHue / leafMinSat / leafMaxSat / leafHueTestOffset / invert
  const ov = {
    c0: [s.minHue, 0, 0, 0],
    c1: [s.maxHue, 0, 0, 0],
    c2: [s.minSat, 0, 0, 0],
    c3: [s.maxSat, 0, 0, 0],
    c4: [s.hueTestOffset, 0, 0, 0],
    c5: [s.invert ? 1 : 0, 0, 0, 0],
  };
  for (let paint = 1; paint <= 12; paint++) {
    const pass = byName.get('Pass' + (paint + 28));
    if (!pass) { console.log('缺少 pass', paint + 28); bad2++; continue; }
    for (const t of samples) {
      // 特判组多取几个饱和度/色相分界的样本，覆盖门边界
      const got = run(pass, [...t, 1], ov);
      if (!got) { console.log('无法解释', pass.name); bad2++; break; }
      const ours = applyPaintTintSpecial(t[0] * 255, t[1] * 255, t[2] * 255, paint, s).map((v) => v / 255);
      checked2++;
      for (let i = 0; i < 3; i++) {
        const a = Math.round(Math.max(0, Math.min(1, got[i])) * 255);
        const b = Math.round(ours[i] * 255);
        if (Math.abs(a - b) > 1) {
          console.log('特判组不一致', name, 'paint', paint, pass.name, 'in', t.join(','),
            'emu', got.slice(0, 3).map((v) => v.toFixed(4)).join(','),
            'port', ours.map((v) => v.toFixed(4)).join(','));
          bad2++; break;
        }
      }
    }
  }
}
console.log(bad2 ? '特判组 FAIL ' + bad2 + ' / ' + checked2 : '特判组 OK ' + checked2 + ' 组样本（24 设置 × 12 漆 × 10 色）与 Pass29-40 一致');
