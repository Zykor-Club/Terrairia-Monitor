// 水面高光的 Canvas2D 近似。WaterShaderData.cs:108、:131–177、:314–326
// 用 Images/Misc/Ripples 向四分之一分辨率缓冲注入扰动，再由 GPU 更新波场。
// 本函数只给高光带采样，x/y 为绝对格坐标，t 为毫秒，dx/dy 为原生纹理像素。
const TAU = Math.PI * 2;
const DISPLACEMENT = 32 * 0.1;
const LATERAL = DISPLACEMENT * 0.1;

export function waveOffset(x, y, t, waterStyle = 0) {
  if (waterStyle === 14) {
    // 微光相位源自 LiquidRenderer.cs:762–765。Main.cs:17422–17424 的帧计数按 60 Hz 换算。
    const ticks = (t * 0.06) % 216000;
    const phase = TAU * ((x + y / 6) / 10 - ticks / 360);
    const crest = Math.sin(phase);
    return { dx: LATERAL * Math.cos(phase), dy: DISPLACEMENT * 0.5 * crest, alpha: 0.1 + 0.08 * crest };
  }

  // WaterShaderData.cs:121–122：强度 1 时每秒推进 0.75。FilterWaterDistortion 的两层噪声
  // 使用 0.1/0.2 的空间尺度和相反的 0.04·progress 滚动，位移量见原版 obj19 指令 #34、#39–42。
  // 系数参考本地 Open-Terraria `GLWaterDistortion.ts:36–43` 对 1.4.5.6 同名 shader 的复原。
  // 256 px 噪声纹理换算为 16 格。斜向每 UV 8 周期、亮度和材质减振是高光带的近似参数。
  const uv = (x + y) / 16;
  const drift = ((t * 0.00075) % 86400) * 0.04;
  const phase1 = TAU * 8 * (uv * 0.1 + drift);
  const phase2 = TAU * 8 * (uv * 0.2 - drift);
  const crest = (Math.sin(phase1) - Math.sin(phase2)) * 0.5;
  const lateral = (Math.cos(phase1) - Math.cos(phase2)) * 0.5;
  // 入液扰动受黏度抑制（WaterShaderData.cs:211–214，LiquidRenderer.cs:112）。使用贴图编号。
  const gain = waterStyle === 11 ? 0.55 : waterStyle === 1 ? 0.7 : 1;
  return { dx: LATERAL * lateral * gain, dy: DISPLACEMENT * crest * gain, alpha: (0.1 + 0.08 * crest) * gain };
}
