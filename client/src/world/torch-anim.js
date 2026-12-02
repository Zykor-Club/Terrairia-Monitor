// Flame_0：6×24 槽，步长 22px。TileDrawing.cs:4729–4736,3482 取存档帧的 20×20 区域。
const SOURCE_SIZE = 20;
export const TORCH_PATCH = 24;  // 左右各留 2px、顶部留 4px 给抖动。
export const TORCH_PHASES = 8;
const PHASE_MASK = TORCH_PHASES - 1;

// Main.cs:63361–63365 每 5 次绘制重掷。以 60Hz 为基准，使用 rAF 的单调时间。
export const torchStep = (now) => Math.floor(now * 12 / 1000);

export function torchSeed(x, y) {
  // 世界坐标各占 16 位，混合仍为 32 位双射。
  const cell = (x << 16) | y;
  let bits = Math.imul(cell ^ (cell >>> 16), 0x45d9f3b);
  bits = Math.imul(bits ^ (bits >>> 16), 0x45d9f3b);
  return (bits ^ (bits >>> 16)) >>> 0;
}

export function torchPhase(seed, step) {
  const stride = 1 + 2 * ((seed >>> 8) & 3);
  // 每轮读取下一组种子位，避免低位偶然相同的两格长期同相。
  const shift = (step >>> 3) & 31;
  const rotated = (seed >>> shift) | (seed << (32 - shift));
  return (rotated + step * stride) & PHASE_MASK;
}

const DISCO = [
  [255, 0, 0], [255, 128, 0], [255, 255, 0], [128, 255, 0],
  [0, 255, 0], [0, 255, 128], [0, 255, 255], [0, 128, 255],
  [0, 0, 255], [128, 0, 255], [255, 0, 255], [255, 0, 128],
].map((rgb) => [...rgb, 0]);
// Main.cs:19856–19912 每 tick 走 7 色阶。保留通道顺序，以 12 个缓存色近似。
export const torchDiscoPhase = (step) => Math.floor(step * 5 / 18) % DISCO.length;

function jitters(phase) {
  // Utils.cs:2312–2342 的 48 位种子推进。TileDrawing.cs:3478–3482 随机偏移取整到缓存像素。
  let seed = BigInt(phase + 1) * 0x1f123bb5n;
  const next = (range) => {
    seed = (seed * 25214903917n + 11n) & 0xffffffffffffn;
    return Number(seed >> 17n) % range;
  };
  return Array.from({ length: 7 }, () => [
    2 + Math.round((next(21) - 10) * 0.15),
    4 + Math.round((next(11) - 10) * 0.35),
  ]);
}

const OFFSETS = Array.from({ length: TORCH_PHASES }, (_, i) => jitters(i));
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function createTorchAtlasCache() {
  const atlases = new Map();
  return (image, frameX, frameY) => {
    const key = frameY * 256 + frameX;
    const cached = atlases.get(key);
    if (cached) return cached;
    const style = Math.floor(frameY / 22);
    const disco = style === 14;
    // TileDrawing.cs:3458–3470。这些通道是 Premultiplied AlphaBlend 的乘色。
    const tints = disco ? DISCO : [style === 22 ? [50, 50, 100, 20]
      : style === 23 ? [255, 255, 255, 200] : [100, 100, 100, 0]];
    const source = canvas(SOURCE_SIZE, SOURCE_SIZE).getContext('2d');
    source.drawImage(image, frameX, frameY, SOURCE_SIZE, SOURCE_SIZE, 0, 0, SOURCE_SIZE, SOURCE_SIZE);
    const rgba = source.getImageData(0, 0, SOURCE_SIZE, SOURCE_SIZE).data;
    const width = TORCH_PATCH * TORCH_PHASES, height = TORCH_PATCH * tints.length;
    const add = canvas(width, height).getContext('2d');
    const over = tints[0][3] ? canvas(width, height).getContext('2d') : null;
    const sum = new Float32Array(TORCH_PATCH * TORCH_PATCH * 4);
    const addPixels = add.createImageData(TORCH_PATCH, TORCH_PATCH);
    const overPixels = over?.createImageData(TORCH_PATCH, TORCH_PATCH);
    for (let row = 0; row < tints.length; row++) {
      const [r, g, b, a] = tints[row].map((v) => v / 255);
      for (let phase = 0; phase < TORCH_PHASES; phase++) {
        sum.fill(0);
        for (const [dx, dy] of OFFSETS[phase]) {
          for (let y = 0; y < SOURCE_SIZE; y++) {
            for (let x = 0; x < SOURCE_SIZE; x++) {
              const s = (y * SOURCE_SIZE + x) * 4, alpha = rgba[s + 3] / 255;
              if (!alpha) continue;
              const i = ((y + dy) * TORCH_PATCH + x + dx) * 4;
              const keep = 1 - alpha * a;
              sum[i] = sum[i] * keep + rgba[s] * alpha * r;
              sum[i + 1] = sum[i + 1] * keep + rgba[s + 1] * alpha * g;
              sum[i + 2] = sum[i + 2] * keep + rgba[s + 2] * alpha * b;
              sum[i + 3] = sum[i + 3] * keep + 255 * alpha * a;
            }
          }
        }
        for (let i = 0; i < sum.length; i += 4) {
          // Canvas 无法直接存 RGB > alpha。先 source-over 扣底色，再用 lighter 加剩余 RGB。
          const a = sum[i + 3];
          const vr = Math.max(0, sum[i] - a), vg = Math.max(0, sum[i + 1] - a), vb = Math.max(0, sum[i + 2] - a);
          const peak = Math.min(255, Math.max(vr, vg, vb));
          addPixels.data[i] = peak ? vr * 255 / peak : 0;
          addPixels.data[i + 1] = peak ? vg * 255 / peak : 0;
          addPixels.data[i + 2] = peak ? vb * 255 / peak : 0;
          addPixels.data[i + 3] = peak;
          if (overPixels) {
            for (let c = 0; c < 3; c++) overPixels.data[i + c] = a ? Math.min(255, sum[i + c] * 255 / a) : 0;
            overPixels.data[i + 3] = a;
          }
        }
        add.putImageData(addPixels, phase * TORCH_PATCH, row * TORCH_PATCH);
        if (over) over.putImageData(overPixels, phase * TORCH_PATCH, row * TORCH_PATCH);
      }
    }
    const entry = { add: add.canvas, over: over?.canvas, disco };
    atlases.set(key, entry);
    return entry;
  };
}
