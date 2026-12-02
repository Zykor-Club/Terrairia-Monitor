// 实时世界：从 TShock 插件（MapViewerPlugin）的 HTTP 端点取分段，写进与 wld.js 同构的数组。
// 服务端格式见 MapViewer/docs/10-实时数据服务.md。
// 设计要点：
//   · 世界对象形状与 parseWorld() 的返回值一致，tex.js/frames.js/light.js 不用改；
//   · 分段解码是「原地覆盖」，不重新分配数组；
//   · frameX === -1 表示该格没有存盘帧（普通方块），客户端按邻接表自算。
import { F_ACTIVE, F_HALF, F_INACTIVE, F_LIQUID_SHIFT, F_SHIMMER, F_SLOPE_SHIFT } from './wld.js';

const MAGIC = 0x3153564d; // "MVS1" 小端

/** 按 /hello 的尺寸建一个空世界（数组与 wld.js 同构）。 */
export function createLiveWorld(hello) {
  const w = hello.w | 0, h = hello.h | 0, n = w * h;
  const tiles = {
    type: new Uint16Array(n),
    wall: new Uint16Array(n),
    liquid: new Uint8Array(n),
    flags: new Uint8Array(n),
    aux: new Uint8Array(n),
    fnum: new Uint8Array(n),
    wfx: new Uint8Array(n),
    wfy: new Uint8Array(n),
    waux: new Uint8Array(n),
    wire: new Uint8Array(n),
    slope: new Uint8Array(n),
    half: new Uint8Array(n),
    coat: new Uint8Array(n),
    frames: { x: new Int16Array(n), y: new Int16Array(n), stored: new Uint8Array(n) },
  };
  return {
    live: true,
    name: hello.name || "（未命名）",
    w, h,
    version: 0,
    worldSurface: hello.surface | 0,
    rockLayer: hello.rock | 0,
    // 森林树冠变体：插件 /hello 会带上 Main.treeX / Main.treeStyle（WorldFile.cs:2077-2083 对应字段）
    treeX: Array.isArray(hello.treeX) ? hello.treeX : [0, 0, 0],
    treeStyle: Array.isArray(hello.treeStyle) ? hello.treeStyle : [0, 0, 0, 0],
    skyY: (hello.surface | 0) || Math.round(h * 0.3),
    sectionW: hello.sectionW | 0,
    sectionH: hello.sectionH | 0,
    tiles,
    activeCount: 0,
    rev: 0,
  };
}

/** 解码一个分段并原地写入 world，返回 { sx, sy, w, h, cells, ms }。 */
export function applySection(world, buf) {
  const t0 = performance.now();
  const dv = new DataView(buf);
  if (buf.byteLength < 16 || dv.getUint32(0, true) !== MAGIC) throw new Error("分段魔数不匹配");
  const sx = dv.getUint16(4, true), sy = dv.getUint16(6, true);
  const w = dv.getUint16(8, true), h = dv.getUint16(10, true);
  const runs = dv.getUint32(12, true);
  const T = world.tiles, FR = world.tiles.frames;
  const H = world.h;
  const x0 = sx * (world.sectionW || 200), y0 = sy * (world.sectionH || 150);

  let off = 16, cells = 0;
  for (let r = 0; r < runs; r++) {
    const count = dv.getUint16(off, true); off += 2;
    const type = dv.getUint16(off, true);
    const wall = dv.getUint16(off + 2, true);
    const liquid = dv.getUint8(off + 4);
    const f1 = dv.getUint8(off + 5);
    const misc = dv.getUint8(off + 6);
    const fx = dv.getInt16(off + 7, true);
    const fy = dv.getInt16(off + 9, true);
    const wf = dv.getUint8(off + 11);
    const paint = dv.getUint8(off + 12);
    const wpaint = dv.getUint8(off + 13);
    const coat = dv.getUint8(off + 14);   // 涂层：2/4 回声方块/墙，8/16 发光方块/墙（1.4.6.1 起 15 字节）
    off += 15;

    let f = 0;
    if (f1 & 0x01) f |= F_ACTIVE;
    const lt = (f1 >> 2) & 3;              // 0 水 1 岩浆 2 蜂蜜 3 微光
    if (lt === 3) f |= F_SHIMMER;
    else if (lt >= 0) f |= ((lt + 1) << F_LIQUID_SHIFT);
    if (f1 & 0x02) f |= F_INACTIVE;
    const half = (misc >> 3) & 1;
    const slopeRaw = misc & 0x07;          // 内存里的 slope()（0..4，四档斜坡）
    // 与 .wld 的差异：文件里 slope 字节 = 内存值 + 1（1 表示半砖），这里内存值直接 &3 即客户端编码。
    // 实测 90,000 格对拍：raw 3 → 3、raw 4 → 0，与离线解析完全一致。
    if (half) f |= F_HALF;
    else if (slopeRaw > 0) f |= (slopeRaw & 3) << F_SLOPE_SHIFT;

    const wire = ((f1 & 0x10) ? 1 : 0) | ((f1 & 0x20) ? 2 : 0) | ((f1 & 0x40) ? 4 : 0) | ((f1 & 0x80) ? 8 : 0);
    const fnum = (misc >> 4) & 3;
    const wfx = wf & 0x0F, wfy = (wf >> 4) & 0x07;
    const stored = fx !== -1 ? 1 : 0;

    // 行优先：段内先 x 后 y 逐格递增
    let i = cells;
    for (let k = 0; k < count; k++, i++) {
      const gx = x0 + (i % w), gy = y0 + (i / w | 0);
      const idx = gx * H + gy;
      T.type[idx] = type;
      T.wall[idx] = wall;
      T.liquid[idx] = liquid;
      T.flags[idx] = f;
      T.aux[idx] = paint;
      T.waux[idx] = wpaint;
      T.wire[idx] = wire;
      T.fnum[idx] = fnum;
      T.slope[idx] = half ? 0 : ((slopeRaw > 4 ? 0 : slopeRaw) & 7);
      T.half[idx] = half;
      T.wfx[idx] = wfx;
      T.wfy[idx] = wfy;
      T.coat[idx] = coat;
      FR.x[idx] = fx;
      FR.y[idx] = fy;
      FR.stored[idx] = stored;
      if (f & F_ACTIVE) world.activeCount++;
    }
    cells += count;
  }
  world.rev++;
  return { sx, sy, w, h, cells, ms: performance.now() - t0 };
}

/** 连接插件：返回 { world, hello, base, section(sx,sy) }。 */
export async function connectLive(baseUrl, token) {
  const base = baseUrl.replace(/\/?$/, '/');
  const q = token ? '?token=' + encodeURIComponent(token) : '';
  const res = await fetch(base + 'hello' + q, { cache: 'no-store' });
  if (!res.ok) throw new Error('连接失败 HTTP ' + res.status + '（插件没启动或端口不对）');
  const hello = await res.json();
  if (!hello.ok) throw new Error('服务端拒绝：' + JSON.stringify(hello));
  const world = createLiveWorld(hello);
  // 服务端目前没有版本号，靠「段字节完全相同」判断未变化：不变就不必作废分块，
  // 否则 1 Hz 轮询会把视口里几十个块每秒重画一遍（实测 2.5 s/轮）。
  const hashes = new Map();
  const section = async (sx, sy) => {
    const u = base + 'section?sx=' + sx + '&sy=' + sy + (token ? '&token=' + encodeURIComponent(token) : '');
    const r0 = await fetch(u, { cache: 'no-store' });
    if (!r0.ok) throw new Error('分段 ' + sx + ',' + sy + ' HTTP ' + r0.status);
    const buf = await r0.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 0x01000193); }
    const key = sx + ',' + sy;
    if (hashes.get(key) === h) {
      const t0 = performance.now();
      return { sx, sy, w: (hello.sectionW | 0), h: (hello.sectionH | 0), cells: 0, ms: performance.now() - t0, unchanged: true };
    }
    hashes.set(key, h);
    return applySection(world, buf);
  };
  /** 段版本快照（插件 0.1.0+）：返回 Map<"sx,sy", uint32>。旧插件没有这条路由会抛错，调用方回落。 */
  const versions = async (sx0, sy0, sx1, sy1) => {
    const u = base + 'versions?sx0=' + sx0 + '&sy0=' + sy0 + '&sx1=' + sx1 + '&sy1=' + sy1 + (token ? '&token=' + encodeURIComponent(token) : '');
    const r0 = await fetch(u, { cache: 'no-store' });
    if (!r0.ok) throw new Error('versions HTTP ' + r0.status);
    const b = new DataView(await r0.arrayBuffer());
    if (b.byteLength < 8 || b.getUint8(0) !== 0x4d) throw new Error('versions 包头不对');
    const n = b.getUint16(4, true);
    const out = new Map();
    let o = 8;
    for (let i = 0; i < n; i++) {
      const sx = b.getUint16(o, true), sy = b.getUint16(o + 2, true), v = b.getUint32(o + 4, true);
      out.set(sx + ',' + sy, v);
      o += 8;
    }
    return out;
  };
  return { world, hello, base, section, versions, hashes };
}
