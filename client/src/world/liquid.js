// 液体渲染：忠实移植 Terraria 1.4.6.1 的 LiquidRenderer.InternalPrepareDraw 五轮扫描
// （_analysis/decompiled/terraria1461n/Terraria/GameContent/Liquid/LiquidRenderer.cs:161-616）
// 输出"该画哪一块水面贴图"的指令表，绘制端按 game 的 tileBatch 语义把 water_*.png 的子矩形
// 贴到 (格坐标*16 + LiquidOffset) 处 —— 形状（斜坡水面、拐角、水柱）全部由这些子矩形决定，
// 所以不能再用"按液位高度填矩形"的近似。
import { F_ACTIVE, F_HALF, F_INACTIVE, F_LIQUID_SHIFT, F_SHIMMER } from './wld.js';
import { MAIN, SETS } from './vanilla-sets.js';

// LiquidRenderer.cs:106-112
const WATERFALL_LENGTH = [10, 3, 2, 10];
export const DEFAULT_OPACITY = [0.6, 0.95, 0.95, 0.75];

/**
 * @returns {{x:number,y:number,sx:number,sy:number,sw:number,sh:number,ox:number,oy:number,
 *            type:number,opacity:number,isSurface:boolean,hasWall:boolean}[]}
 *   x/y = 世界格坐标；sx/sy/sw/sh = water_*.png 里的源矩形；ox/oy = 贴到格内时的像素偏移。
 */
export function computeLiquid(world, x0, y0, w, h) {
  const GX0 = x0 - 2, GY0 = y0 - 2;
  const GW = w + 4, GH = h + 4;
  const N = GW * GH;
  const idx = (gx, gy) => (gx - GX0) * GH + (gy - GY0);

  const lev = new Float32Array(N);
  const isSolid = new Uint8Array(N);
  const isHalf = new Uint8Array(N);
  const hasLiq = new Uint8Array(N);
  const ltype = new Uint8Array(N);
  const vlev = new Float32Array(N);
  const vis = new Uint8Array(N);
  const opa = new Float32Array(N);
  const vtype = new Uint8Array(N);
  const hasWall = new Uint8Array(N);
  const lw = new Float32Array(N), rw = new Float32Array(N), tw = new Float32Array(N), bw = new Float32Array(N);
  const vlw = new Float32Array(N), vrw = new Float32Array(N), vtw = new Float32Array(N), vbw = new Float32Array(N);
  const eL = new Uint8Array(N), eR = new Uint8Array(N), eT = new Uint8Array(N), eB = new Uint8Array(N);
  const fox = new Int16Array(N), foy = new Int16Array(N);

  const { type, wall, liquid, flags } = world.tiles;

  // ---- 初始化：读每格的液量/固体/半砖/液体类型 ----
  for (let gx = GX0; gx < GX0 + GW; gx++) {
    for (let gy = GY0; gy < GY0 + GH; gy++) {
      const k = idx(gx, gy);
      if (gx < 0 || gy < 0 || gx >= world.w || gy >= world.h) { lev[k] = 0; isSolid[k] = 1; continue; }
      const i = gx * world.h + gy;
      const f = flags[i];
      const t = type[i];
      lev[k] = liquid[i] / 255;
      const half = (f & F_HALF) !== 0;
      // LiquidRenderer.cs:198 → WorldGen.cs:70551–70575：实心斜坡挡水，锤过的平台和制动关闭的方块仍透水。
      isSolid[k] = (f & (F_ACTIVE | F_INACTIVE)) === F_ACTIVE && MAIN.tileSolid[t] && !MAIN.tileSolidTop[t] ? 1 : 0;
      hasLiq[k] = liquid[i] !== 0 ? 1 : 0;
      // LiquidRenderer.cs:197：只有上方有液的非平台半砖，才能走普通液体层的半格裁剪。
      isHalf[k] = half && gy > 0 && liquid[i - 1] !== 0 && !SETS.Platforms[t] ? 1 : 0;
      hasWall[k] = wall[i] ? 1 : 0;
      ltype[k] = (f & F_SHIMMER) ? 3 : Math.max(0, ((f >> F_LIQUID_SHIFT) & 3) - 1);
      if (isHalf[k] && !hasLiq[k]) ltype[k] = k > 0 ? ltype[k - 1] : 0;
      vlw[k] = 0; vrw[k] = 1; vtw[k] = 0; vbw[k] = 1;
    }
  }

  // ---- 第一轮：可见液面（相邻液体连通处取平均/求和） ----
  for (let gx = GX0 + 2; gx < GX0 + GW - 2; gx++) {
    for (let gy = GY0 + 2; gy < GY0 + GH - 2; gy++) {
      const k = idx(gx, gy);
      let n2 = 0;
      if (isHalf[k] && hasLiq[k - 1]) {
        n2 = 1;
      } else if (!hasLiq[k]) {
        const up = k - 1, down = k + 1, left = k - GH, right = k + GH;
        if (hasLiq[up] && hasLiq[down] && ltype[up] === ltype[down] && !isSolid[up] && !isSolid[down]) {
          n2 = lev[up] + lev[down]; ltype[k] = ltype[up];
        }
        if (hasLiq[left] && hasLiq[right] && ltype[left] === ltype[right] && !isSolid[left] && !isSolid[right]) {
          n2 = Math.max(n2, lev[left] + lev[right]); ltype[k] = ltype[left];
        }
        n2 *= 0.5;
      } else {
        n2 = lev[k];
      }
      vlev[k] = n2;
      vis[k] = n2 !== 0 ? 1 : 0;
    }
  }

  // ---- 第二轮：水流向下渗透（瀑布式递减） + 固体格填满 ----
  for (let gx = 0; gx < GW; gx++) {
    for (let gy = 0; gy < GH; gy++) {
      const k = idx(GX0 + gx, GY0 + gy);
      if (vis[k] && (!isSolid[k] || isHalf[k])) {
        opa[k] = 1;
        vtype[k] = ltype[k];
        const n3 = 1 / (WATERFALL_LENGTH[ltype[k]] + 1);
        let n4 = 1;
        const n5 = Math.min(GH - gy, WATERFALL_LENGTH[ltype[k]] + 1);
        for (let d = 1; d < n5; d++) {
          n4 -= n3;
          if (isSolid[k + d]) break;
          vlev[k + d] = Math.max(vlev[k + d], vlev[k] * n4);
          opa[k + d] = n4;
          vtype[k + d] = ltype[k];
        }
      }
      if (isSolid[k] && !isHalf[k]) {
        vlev[k] = 1; vis[k] = 0;
      } else {
        vis[k] = vlev[k] !== 0 ? 1 : 0;
      }
    }
  }

  // ---- 第三轮：四边墙壁覆盖率 + FrameOffset（决定用图集哪一格） ----
  for (let gx = GX0 + 2; gx < GX0 + GW - 2; gx++) {
    for (let gy = GY0 + 2; gy < GY0 + GH - 2; gy++) {
      const k = idx(gx, gy);
      if (!vis[k]) { eL[k] = eR[k] = eT[k] = eB[k] = 0; continue; }
      const up = k - 1, down = k + 1, left = k - GH, right = k + GH;
      let n9 = 0, n10 = 1, n11 = 0, n12 = 1;
      const v = vlev[k];
      if (!vis[up]) n11 += vlev[down] * (1 - v);
      if (!vis[down] && !isSolid[down] && !isHalf[down]) n12 -= vlev[up] * (1 - v);
      if (!vis[left] && !isSolid[left] && !isHalf[left]) n9 += vlev[right] * (1 - v);
      if (!vis[right] && !isSolid[right] && !isHalf[right]) n10 -= vlev[left] * (1 - v);
      lw[k] = n9; rw[k] = n10; bw[k] = n12; tw[k] = n11;
      eT[k] = ((!vis[up] && !isSolid[up]) || n11 !== 0) ? 1 : 0;
      eB[k] = ((!vis[down] && !isSolid[down]) || n12 !== 1) ? 1 : 0;
      eL[k] = ((!vis[left] && !isSolid[left]) || n9 !== 0) ? 1 : 0;
      eR[k] = ((!vis[right] && !isSolid[right]) || n10 !== 1) ? 1 : 0;
      let zx = 0, zy = 0;
      if (!eL[k]) zx += eR[k] ? 32 : 16;
      if (eL[k] && eR[k]) {
        zx = 16; zy += 32;
        if (eT[k]) zy = 16;
      } else if (!eT[k]) {
        if (!eL[k] && !eR[k]) zy += 48; else zy += 16;
      }
      if (zy === 16 && (eL[k] ^ eR[k]) && ((gy - GY0) + GY0) % 2 === 0) zy += 16;
      fox[k] = zx; foy[k] = zy;
    }
  }

  // ---- 第四轮：可见墙面平滑（相邻三格加权） ----
  for (let gx = GX0 + 2; gx < GX0 + GW - 2; gx++) {
    for (let gy = GY0 + 2; gy < GY0 + GH - 2; gy++) {
      const k = idx(gx, gy);
      if (!vis[k]) continue;
      const up = k - 1, down = k + 1, left = k - GH, right = k + GH;
      vlw[k] = lw[k]; vrw[k] = rw[k]; vtw[k] = tw[k]; vbw[k] = bw[k];
      if (vis[left] && vis[right]) {
        if (eL[k]) vlw[k] = (lw[k] * 2 + lw[left] + lw[right]) * 0.25;
        if (eR[k]) vrw[k] = (rw[k] * 2 + rw[left] + rw[right]) * 0.25;
      }
      if (vis[up] && vis[down]) {
        if (eT[k]) vtw[k] = (tw[k] * 2 + tw[up] + tw[down]) * 0.25;
        if (eB[k]) vbw[k] = (bw[k] * 2 + bw[up] + bw[down]) * 0.25;
      }
    }
  }

  // ---- 第五轮：单边水面接邻格值 / 邻格 FrameOffset 修正 ----
  for (let gx = GX0 + 2; gx < GX0 + GW - 2; gx++) {
    for (let gy = GY0 + 2; gy < GY0 + GH - 2; gy++) {
      const k = idx(gx, gy);
      if (!hasLiq[k]) continue;
      const up = k - 1, down = k + 1, left = k - GH, right = k + GH;
      if (eT[k] && !eB[k] && (eL[k] ^ eR[k])) {
        if (eR[k]) { vrw[k] = vrw[down]; vtw[k] = vtw[left]; }
        else { vlw[k] = vlw[down]; vtw[k] = vtw[right]; }
      } else if (fox[down] === 16 && foy[down] === 32) {
        if (vlw[k] > 0.5) { vlw[k] = 0; fox[k] = 0; foy[k] = 0; }
        else if (vrw[k] < 0.5) { vrw[k] = 1; fox[k] = 32; foy[k] = 0; }
      }
    }
  }

  // ---- 第六轮：内凹拐角 ----
  for (let gx = GX0 + 2; gx < GX0 + GW - 2; gx++) {
    for (let gy = GY0 + 2; gy < GY0 + GH - 2; gy++) {
      const k = idx(gx, gy);
      if (!hasLiq[k]) continue;
      if (eB[k] || eL[k] || eT[k] || eR[k]) continue;
      const up = k - 1, left = k - GH, right = k + GH;
      if (eT[up] && eL[left]) {
        fox[k] = Math.max(4, Math.trunc(16 - vlw[left] * 16)) - 4;
        foy[k] = 48 + Math.max(4, Math.trunc(16 - vtw[up] * 16)) - 4;
        vlw[k] = 0; vtw[k] = 0; vrw[k] = 1; vbw[k] = 1;
      } else if (eT[right] && eR[left]) {
        fox[k] = 32 - Math.min(16, Math.trunc(vrw[left] * 16) - 4);
        foy[k] = 48 + Math.max(4, Math.trunc(16 - vtw[right] * 16)) - 4;
        vlw[k] = 0; vtw[k] = 0; vrw[k] = 1; vbw[k] = 1;
      }
    }
  }

  // ---- 生成绘制指令（LiquidRenderer.cs:509-558） ----
  const out = [];
  const surfaceY = world.skyY || world.bounds?.top || 0;
  for (let gx = x0; gx < x0 + w; gx++) {
    for (let gy = y0; gy < y0 + h; gy++) {
      const k = idx(gx, gy);
      if (!vis[k]) continue;
      let n21 = Math.min(0.75, vlw[k]);
      let n22 = Math.max(0.25, vrw[k]);
      let n23 = Math.min(0.75, vtw[k]);
      let n24 = Math.max(0.25, vbw[k]);
      if (isHalf[k] && isSolid[k] && n24 > 0.5) n24 = 0.5;
      const isVisible = hasWall[k] || !isHalf[k] || !hasLiq[k] || !(lev[k] < 1);
      if (!isVisible) continue;
      const sw = Math.ceil((n22 - n21) * 16);
      const sh = Math.ceil((n24 - n23) * 16);
      if (sw <= 0 || sh <= 0) continue;
      // 水面判定按「上方没有可见液体、也不是固体」的语义来，而不是看本格图集偏移：
      // 半砖/斜坡/部分液位的水面拿到的都是边缘帧（fox/foy != 16/0），按旧判据会被当成
      // 水体帧画，于是既没有 1280 那条水线、也没有波浪高光（m19082 报的「半砖液体没有波纹」）。
      const upK = k - 1;
      const openTop = gy > 0 && !isSolid[upK] && !vis[upK];
      out.push({
        x: gx, y: gy,
        sx: Math.trunc(16 - n22 * 16) + fox[k],
        sy: Math.trunc(16 - n24 * 16) + foy[k],
        sw, sh,
        ox: Math.floor(n21 * 16), oy: Math.floor(n23 * 16),
        type: vtype[k],
        opacity: opa[k] || 1,
        isSurface: openTop && gy > surfaceY - 40,
        hasWall: hasWall[k] === 1,
      });
    }
  }
  return out;
}

// 本地动画跟溢流共用 60 Hz 时钟。LiquidRenderer.cs:638–649 的表面帧固定，
// 只让内流图集推进。3/7 tick 是地图的联动速度，原版普通液体另受风速影响（:826–842）。
export function liquidAtlasFrame(now, kind) {
  const tick = Math.max(0, Math.floor(now * 60 / 1000 + 1e-8));
  return Math.floor(tick / (kind === 0 ? 3 : 7)) % 16;
}
