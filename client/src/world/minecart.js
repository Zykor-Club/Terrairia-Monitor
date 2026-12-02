// 矿车轨道（TileID 314）的绘制表，全部出自 Terraria/Minecart.cs：
// `_texturePosition`（:91 声明，:109-435 初始化，最后统一 ×18），映射到 minecart-table.js 的 GRID；
// `_leftSideConnection` / `_rightSideConnection`（:83-85，-1/0/1/2）、`_trackType`（:87，0 普通 / 1 压力板 / 2 加速器）；
// `_tileHeight`（:114 分配，:437-447 把非负值换成 (8-v)*2）决定端点缓冲（DrawBumper/DrawBouncyBumper :1477-1501）。
// 绘制逻辑见 Terraria/GameContent/Drawing/TileDrawing.cs:3818 DrawTile_MinecartTrack。
// 要点：世界文件里 frameX / frameY 存的是**帧号 0..39**（不是像素坐标），frameY === -1 表示没有背面层。
import { GRID, LEFT, RIGHT, TRACK, HEIGHT } from './minecart-table.js';
import { F_ACTIVE } from './wld.js';

export function minecartFrame(id) { return id >= 0 && id < GRID.length ? id : -1; }
// 加速器的 4 帧循环跟游戏里 Main.tileFrame[314] 同步；这里用时间近似（每 120 ms 一帧）。
export function minecartAnim(now = performance.now()) { return Math.floor(now / 120) % 4; }

// Minecart.cs:1536 GetSourceRect：只有 <36 且 trackType==2 的帧才加动画偏移。
export function minecartSource(id, anim = 0) {
  if (id < 0 || id >= GRID.length) return null;
  const [sx, sy] = GRID[id];
  const dy = (id < 36 && TRACK[id] === 2) ? 18 * anim : 0;
  return { sx, sy: sy + dy };
}
export function minecartLeftDecoration(id) { return id >= 0 && id < 36 && LEFT[id] === 2; }
export function minecartRightDecoration(id) { return id >= 0 && id < 36 && RIGHT[id] === 2; }

// Minecart.cs:1477 DrawBumper —— 端点缓冲画在 (tileY-1)，帧 39；:1490 DrawBouncyBumper 走帧 38。
// 判定用 _tileHeight：第 0 列是 -1 直接算缓冲，否则看第 7 列是否 -1；弹力段用 -2 哨兵。
export function minecartBumper(id) {
  if (id < 0 || id >= 36) return 0;
  const h = HEIGHT[id];
  const bumper = h[0] !== -1 ? h[7] === -1 : true;
  if (bumper) return 39;
  const bouncy = h[0] !== -2 ? h[7] === -2 : true;
  return bouncy ? 38 : 0;
}

// Minecart.cs:1338 TrackColors：相邻轨道格有漆时，颜色沿轨道蔓延到本格的前/后层，
// 让一段连续轨道的配色不出现断口。前层取「左/右连接高度相同」的那一侧的邻居，后层同理。
export function trackColors(world, i) {
  const W = world.w, H = world.h;
  const aux = world.tiles.aux;
  const FR = world.frames || world.tiles.frames;
  const paintOf = (idx) => {
    if (idx < 0) return 0;
    const f = world.tiles.flags[idx];
    return (f & F_ACTIVE) && world.tiles.type[idx] === 314 ? aux[idx] : 0;
  };
  const color = aux[i] || 0;
  let front = color, back = color;
  if (!FR.stored[i] || FR.y[i] === -1) return { front, back };
  const fx = FR.x[i], fy = FR.y[i];
  const lf = LEFT[fx], rf = RIGHT[fx], lb = LEFT[fy], rb = RIGHT[fy];
  const x = Math.floor(i / H), y = i - x * H;
  // 与 vanilla 同构：连接值 0→垂直 -1 格、1→同高、2→+1 格；-1（无连接）取同高。
  const dy = (v) => (v === 0 ? -1 : v === 2 ? 1 : 0);
  const nb = ["lf", "rf", "lb", "rb"].map((k, n) => {
    const v = [lf, rf, lb, rb][n];
    const nx = n % 2 ? x + 1 : x - 1;
    if (nx < 0 || nx >= W) return 0;
    const ny = y + dy(v);
    if (ny < 0 || ny >= H) return 0;
    return paintOf(nx * H + ny);
  });
  const [lfC, rfC, lbC, rbC] = nb;
  if (lf === lb) {
    if (rfC) front = rfC; else if (lfC) front = lfC;
    if (rbC) back = rbC; else if (lbC) back = lbC;
    return { front, back };
  }
  if (rf === rb) {
    if (lfC) front = lfC; else if (rfC) front = rfC;
    if (lbC) back = lbC; else if (rbC) back = rbC;
    return { front, back };
  }
  if (!rfC) { if (lfC) front = lfC; }
  else if (lfC) front = rf <= lf ? rfC : lfC;
  if (!rbC) { if (lbC) back = lbC; }
  else if (lbC) back = rb <= lb ? rbC : lbC;
  return { front, back };
}

export function minecartTracks() { return { GRID, LEFT, RIGHT, TRACK, HEIGHT }; }
