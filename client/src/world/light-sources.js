// 由 tools/gen-light-sources.mjs 生成。基线 Terraria 1.4.6.1。
// 源码 TileLightScanner.cs:108–150, 165–340, 342–3148，TorchID.cs，Main.cs。
import { paintColor } from './paint.js';
import { F_ACTIVE, F_INACTIVE, COAT_INVISIBLE_BLOCK } from './wld.js';
import { TILE_BLOCK_LIGHT } from './light-block.js';
import { MAIN } from './vanilla-sets.js';

const LIT_IDS = [
  4, 17, 19, 20, 22, 26, 27, 31, 33, 34, 35, 37, 42, 49, 58, 61, 70, 71,
  72, 76, 77, 83, 84, 92, 93, 95, 96, 98, 100, 109, 125, 126, 129, 133, 140, 149,
  160, 171, 173, 174, 184, 190, 204, 209, 215, 237, 238, 262, 263, 264, 265, 266, 267, 268,
  270, 271, 286, 302, 316, 317, 318, 327, 336, 340, 341, 342, 343, 344, 346, 347, 348, 349,
  350, 354, 356, 370, 372, 381, 390, 391, 405, 415, 416, 417, 418, 429, 463, 491, 500, 501,
  502, 503, 517, 519, 528, 534, 535, 536, 537, 539, 540, 548, 564, 568, 569, 570, 572, 578,
  580, 581, 582, 592, 593, 594, 597, 598, 613, 614, 619, 620, 625, 626, 627, 628, 633, 634,
  637, 638, 646, 656, 658, 659, 660, 663, 667, 684, 687, 688, 689, 690, 691, 692, 695, 696,
  699, 701, 703, 708, 711, 717, 718, 719, 739,
];
const WALL_IDS = [
  33, 44, 137, 153, 154, 155, 156, 164, 165, 166, 174, 175, 176, 182, 341, 342, 343, 344,
  345, 346, 357,
];
const TILE_CASE_IDS = [
  4, 17, 20, 22, 26, 27, 31, 33, 34, 35, 37, 42, 49, 61, 70, 71, 72, 77,
  83, 84, 92, 93, 95, 96, 98, 100, 125, 126, 129, 133, 140, 149, 160, 171, 173, 174,
  184, 190, 204, 209, 215, 235, 237, 238, 262, 263, 264, 265, 266, 267, 268, 270, 271, 286,
  302, 316, 317, 318, 327, 336, 340, 341, 342, 343, 344, 347, 348, 349, 350, 354, 356, 370,
  372, 381, 390, 391, 405, 415, 416, 417, 418, 429, 463, 491, 500, 501, 502, 503, 517, 519,
  528, 534, 535, 536, 537, 539, 540, 548, 564, 568, 569, 570, 572, 578, 580, 581, 582, 592,
  593, 594, 597, 598, 613, 614, 619, 620, 625, 626, 627, 628, 633, 634, 637, 638, 646, 656,
  658, 659, 660, 663, 667, 687, 688, 689, 690, 691, 692, 695, 696, 699, 703, 708, 711, 717,
  718, 719, 739,
];
export { TILE_CASE_IDS };
function mask(ids) {
  const a = new Uint8Array(ids.at(-1) + 1);
  for (const id of ids) a[id] = 1;
  return a;
}
export const LIGHTED = mask(LIT_IDS);
export const WALL_LIGHTED = mask(WALL_IDS);
export const TORCH_COLORS = [[1,0.95,0.8],[0,0.1,1.3],[1,0.1,0.1],[0,1,0.1],[0.9,0,0.9],[1.4,1.4,1.4],[0.9,0.9,0],"Demon",[1,1.6,0.5],[0.75,0.85,1.4],[1,0.5,0],[1.4,1.4,0.7],[0.75,1.3499999,1.5],[0.95,0.75,1.3],"Disco",[1,0,1],[1.4,0.85,0.55],[0.25,1.3,0.8],[0.95,0.4,1.4],[1.4,0.7,0.5],[1.25,0.6,1.2],[0.75,1.45,0.9],[0.3,0.78,1.2],"Shimmer"];

const idiv = (n, d) => Math.trunc(n / d);
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const scaleRgb = (rgb, factor) => rgb.map(v => v * factor);
const colorBytes = (rgb, factor) => rgb.map(v => Math.trunc(v * factor / 255));

export function emitterScene(scene = {}, time = 27000, dayTime = true) {
  // 场景 RGB 使用 0–1。未提供 Disco 状态时用白色。
  const rgb = scene.discoRgb ?? [scene.discoR ?? 1, scene.discoG ?? 1, scene.discoB ?? 1];
  return {
    ...scene,
    time: scene.time ?? time, dayTime: scene.dayTime ?? dayTime,
    demonTorch: scene.demonTorch ?? 1, // Main.cs 的初值
    mouseTextColor: scene.mouseTextColor ?? 222,
    DiscoR: rgb[0] * 255, DiscoG: rgb[1] * 255, DiscoB: rgb[2] * 255,
    cageFrames: scene.cageFrames ?? 25,
    globalTimeWrappedHourly: scene.globalTimeWrappedHourly ?? 0,
    sundialCooldown: scene.sundialCooldown ?? 0, moondialCooldown: scene.moondialCooldown ?? 0,
    timeForVisualEffects: scene.timeForVisualEffects ?? 0,
    raining: scene.raining ?? false,
  };
}

// Main.cs:49211–49264，RGB 先量化为 byte，再进入 Vector3。
function hsl(hue, sat, light) {
  const hi = light < 0.5 ? light * (1 + sat) : light + sat - light * sat;
  const lo = 2 * light - hi;
  return [hue + 1 / 3, hue, hue - 1 / 3].map(t => {
    if (t < 0) t++;
    if (t > 1) t--;
    const v = 6 * t < 1 ? lo + (hi - lo) * 6 * t
      : 2 * t < 1 ? hi : 3 * t < 2 ? lo + (hi - lo) * (2 / 3 - t) * 6 : lo;
    const c = v * 255, i = Math.floor(c);
    return c - i === 0.5 ? i + (i & 1) : Math.round(c);
  });
}

function portalColor(scene, id) {
  // PortalHelper.cs:380–393，缺少玩家网络状态时走单人模式配色。
  if (scene.netMode) return hsl((0.5 + (scene.myPlayer ?? 0) * 0.16 + id * 0.08) % 1, 1, 0.5);
  return id ? hsl(0.52, 1, 0.6) : hsl(0.12, 1, 0.5);
}

// LiquidRenderer.cs:762–764,804–807。
function shimmerColor(x, y, ticks, scale) {
  const wave = Math.sin(((x + y / 6) / 10 - ticks / 360) * 6.2831854820251465);
  const k = 0.1 + 0.4 * wave;
  return [(165 + 40 * k) / 255 * scale, (130 + 75 * k) / 255 * scale, (14 + k) / 15 * scale];
}

function solidAbove(world, x, y) {
  if (!world || x <= 0 || x >= world.w - 1 || y <= 1 || y >= world.h) return false;
  const i = x * world.h + y - 1, f = world.tiles.flags[i], t = world.tiles.type[i];
  return (f & (F_ACTIVE | F_INACTIVE)) === F_ACTIVE && MAIN.tileSolid[t] && !MAIN.tileSolidTop[t];
}

// 无原版 scanner 的测量种子时，保留随机分布均值。可传入当前 scanner seed 复现抖动。
const meanRandom = { Next: (min, max) => (min + max - 1) / 2, NextFloat: () => 0.5 };
function randomAt(scene, x, y) {
  if (scene.lightRandomSeed == null) return meanRandom;
  const nextSeed = s => (s * 25214903917n + 11n) & 0xffffffffffffn;
  let seed = nextSeed(BigInt(x + 2654435769 + 64 * y + Math.floor(y / 4))) ^ BigInt(scene.lightRandomSeed);
  const bits = n => Number((seed = nextSeed(seed)) >> BigInt(48 - n));
  return {
    Next(min, max) {
      const range = max - min;
      if ((range & -range) === range) return min + Math.floor(range * bits(31) / 2147483648);
      let sample, rem;
      do { sample = bits(31); rem = sample % range; } while (sample - rem + range - 1 >= 2147483648);
      return min + rem;
    },
    NextFloat: () => bits(24) / 16777216,
  };
}

export function torchColor(style, scene = emitterScene()) {
  let r, g, b;
  const value = TORCH_COLORS[style];
  switch (value) {
    case "Demon":
      r = 0.5 * scene.demonTorch + (1 - scene.demonTorch);
      g = 0.3;
      b = scene.demonTorch + 0.5 * (1 - scene.demonTorch);
      return [r, g, b];
    case "Shimmer":
      var num = 0.9;
      var num2 = 0.9;
      num += (270 - scene.mouseTextColor) / 900;
      num2 += (270 - scene.mouseTextColor) / 125;
      num = clamp(num, 0, 1);
      num2 = clamp(num2, 0, 1);
      r = num * 0.9;
      g = num2 * 0.55;
      b = num * 1.2;
      return [r, g, b];
    case "Disco":
      r = scene.DiscoR / 255;
      g = scene.DiscoG / 255;
      b = scene.DiscoB / 255;
      return [r, g, b];
    default: return value ?? [0, 0, 0];
  }
}

export function tileEmission(type, frameX = 0, frameY = 0, paint = 0, scene = emitterScene(),
  x = 0, y = 0, world = null, invisible = false, lightColor = [0, 0, 0], localRandom = randomAt(scene, x, y)) {
  if (!LIGHTED[type]) return null;
  let R = 0, G = 0, B = 0, flag = false;
  switch (type) {
    case 658:
      if (!invisible)
      {
        [R, G, B] = torchColor(23, scene);
        switch (idiv(frameY, 54))
        {
        default:
          R *= 0.2;
          G *= 0.2;
          B *= 0.2;
          break;
        case 1:
          R *= 0.3;
          G *= 0.3;
          B *= 0.3;
          break;
        case 2:
          R *= 0.1;
          G *= 0.1;
          B *= 0.1;
          break;
        }
      }
      break;
    case 356:
      if (scene.sundialCooldown == 0)
      {
        R = 0.45;
        G = 0.25;
        B = 0;
      }
      break;
    case 663:
      if (scene.moondialCooldown == 0)
      {
        R = 0;
        G = 0.25;
        B = 0.45;
      }
      break;
    case 656:
      R = 0.2;
      G = 0.55;
      B = 0.5;
      break;
    case 20:
    {
      var num27 = idiv(frameX, 18);
      if (num27 >= 30 && num27 <= 32)
      {
        R = 0.325;
        G = 0.15;
        B = 0.05;
      }
      break;
    }
    case 634:
      R = 0.65;
      G = 0.3;
      B = 0.1;
      break;
    case 633:
    case 637:
    case 638:
      R = 0.325;
      G = 0.15;
      B = 0.05;
      break;
    case 463:
      R = 0.2;
      G = 0.4;
      B = 0.8;
      break;
    case 491:
      R = 0.5;
      G = 0.4;
      B = 0.7;
      break;
    case 209:
      if (frameX == 234 || frameX == 252)
      {
        var vector11 = scaleRgb(portalColor(scene, 0), 0.65 / 255);
        R = vector11[0];
        G = vector11[1];
        B = vector11[2];
      }
      else if (frameX == 306 || frameX == 324)
      {
        var vector12 = scaleRgb(portalColor(scene, 1), 0.65 / 255);
        R = vector12[0];
        G = vector12[1];
        B = vector12[2];
      }
      break;
    case 415:
      R = 0.7;
      G = 0.5;
      B = 0.1;
      break;
    case 500:
      R = 0.525;
      G = 0.375;
      B = 0.075;
      break;
    case 416:
      R = 0;
      G = 0.6;
      B = 0.7;
      break;
    case 501:
      R = 0;
      G = 0.45;
      B = 0.525;
      break;
    case 417:
      R = 0.6;
      G = 0.2;
      B = 0.6;
      break;
    case 502:
      R = 0.45;
      G = 0.15;
      B = 0.45;
      break;
    case 418:
      R = 0.6;
      G = 0.6;
      B = 0.9;
      break;
    case 503:
      R = 0.45;
      G = 0.45;
      B = 0.675;
      break;
    case 390:
      R = 0.4;
      G = 0.2;
      B = 0.1;
      break;
    case 597:
      switch (idiv(frameX, 54))
      {
      case 0:
        R = 0.05;
        G = 0.8;
        B = 0.3;
        break;
      case 1:
        R = 0.7;
        G = 0.8;
        B = 0.05;
        break;
      case 2:
        R = 0.7;
        G = 0.5;
        B = 0.9;
        break;
      case 3:
        R = 0.6;
        G = 0.6;
        B = 0.8;
        break;
      case 4:
        R = 0.4;
        G = 0.4;
        B = 1.15;
        break;
      case 5:
        R = 0.85;
        G = 0.45;
        B = 0.1;
        break;
      case 6:
        R = 0.8;
        G = 0.8;
        B = 1;
        break;
      case 7:
        R = 0.5;
        G = 0.8;
        B = 1.2;
        break;
      }
      R *= 0.75;
      G *= 0.75;
      B *= 0.75;
      break;
    case 564:
      if (frameX < 36)
      {
        R = 0.05;
        G = 0.3;
        B = 0.55;
      }
      break;
    case 568:
      R = 1;
      G = 0.61;
      B = 0.65;
      break;
    case 569:
      R = 0.12;
      G = 1;
      B = 0.66;
      break;
    case 570:
      R = 0.57;
      G = 0.57;
      B = 1;
      break;
    case 580:
      R = 0.7;
      G = 0.3;
      B = 0.2;
      break;
    case 391:
      R = 0.3;
      G = 0.1;
      B = 0.25;
      break;
    case 381:
    case 517:
    case 687:
      R = 0.25;
      G = 0.1;
      B = 0;
      break;
    case 534:
    case 535:
    case 689:
      R = 0;
      G = 0.25;
      B = 0;
      break;
    case 536:
    case 537:
    case 690:
      R = 0;
      G = 0.16;
      B = 0.34;
      break;
    case 539:
    case 540:
    case 688:
      R = 0.3;
      G = 0;
      B = 0.17;
      break;
    case 625:
    case 626:
    case 691:
      R = 0.3;
      G = 0;
      B = 0.35;
      break;
    case 627:
    case 628:
    case 692:
      R = scene.DiscoR / 255 * 0.25;
      G = scene.DiscoG / 255 * 0.25;
      B = scene.DiscoB / 255 * 0.25;
      break;
    case 184:
      if (frameX == 110)
      {
        R = 0.25;
        G = 0.1;
        B = 0;
      }
      if (frameX == 132)
      {
        R = 0;
        G = 0.25;
        B = 0;
      }
      if (frameX == 154)
      {
        R = 0;
        G = 0.16;
        B = 0.34;
      }
      if (frameX == 176)
      {
        R = 0.3;
        G = 0;
        B = 0.17;
      }
      if (frameX == 198)
      {
        R = 0.3;
        G = 0;
        B = 0.35;
      }
      if (frameX == 220)
      {
        R = scene.DiscoR / 255 * 0.25;
        G = scene.DiscoG / 255 * 0.25;
        B = scene.DiscoB / 255 * 0.25;
      }
      break;
    case 370:
      R = 0.32;
      G = 0.16;
      B = 0.12;
      break;
    case 659:
    case 667:
    case 708:
    {
      var shimmerBaseColor = shimmerColor(x, y, scene.timeForVisualEffects, 1);
      R = shimmerBaseColor[0];
      G = shimmerBaseColor[1];
      B = shimmerBaseColor[2];
      break;
    }
    case 711:
      R = 0.01;
      G = 0.01;
      B = 0.01;
      break;
    case 27:
      if (frameY < 36)
      {
        R = 0.3;
        G = 0.27;
      }
      break;
    case 336:
      R = 0.85;
      G = 0.5;
      B = 0.3;
      break;
    case 340:
      R = 0.45;
      G = 1;
      B = 0.45;
      break;
    case 341:
      R = 0.4 * scene.demonTorch + 0.6 * (1 - scene.demonTorch);
      G = 0.35;
      B = 1 * scene.demonTorch + 0.6 * (1 - scene.demonTorch);
      break;
    case 342:
      R = 0.5;
      G = 0.5;
      B = 1.1;
      break;
    case 343:
      R = 0.85;
      G = 0.85;
      B = 0.3;
      break;
    case 344:
      R = 0.6;
      G = 1.026;
      B = 0.96000004;
      break;
    case 327:
    {
      var num12 = 0.5;
      num12 += (270 - scene.mouseTextColor) / 1500;
      num12 += localRandom.Next(0, 50) * 0.0005;
      R = 1 * num12;
      G = 0.5 * num12;
      B = 0.1 * num12;
      break;
    }
    case 316:
    case 317:
    case 318:
    {
      var num18 = x - idiv(frameX, 18);
      var num19 = y - idiv(frameY, 18);
      var num20 = idiv(num18, 3) * (idiv(num19, 3));
      num20 %= scene.cageFrames;
      var num21 = type - 316;
      var flag6 = scene.jellyfishCageMode?.[num21]?.[num20] == 2;
      if (type == 316)
      {
        if (flag6)
        {
          R = 0.2;
          G = 0.3;
          B = 0.8;
        }
        else
        {
          R = 0.1;
          G = 0.2;
          B = 0.5;
        }
      }
      if (type == 317)
      {
        if (flag6)
        {
          R = 0.2;
          G = 0.7;
          B = 0.3;
        }
        else
        {
          R = 0.05;
          G = 0.45;
          B = 0.1;
        }
      }
      if (type == 318)
      {
        if (flag6)
        {
          R = 0.7;
          G = 0.2;
          B = 0.5;
        }
        else
        {
          R = 0.4;
          G = 0.1;
          B = 0.25;
        }
      }
      break;
    }
    case 719:
    {
      var num14 = (x + y + Math.trunc(scene.globalTimeWrappedHourly * 15)) % 14;
      var num15 = 0;
      var num16 = 0;
      var num17 = 0;
      switch (num14)
      {
      case 0:
        num15 = 255;
        num16 = 171;
        num17 = 183;
        break;
      case 1:
        num15 = 255;
        num16 = 170;
        num17 = 220;
        break;
      case 2:
        num15 = 252;
        num16 = 171;
        num17 = 255;
        break;
      case 3:
        num15 = 224;
        num16 = 171;
        num17 = 255;
        break;
      case 4:
        num15 = 192;
        num16 = 171;
        num17 = 255;
        break;
      case 5:
        num15 = 174;
        num16 = 178;
        num17 = 255;
        break;
      case 6:
        num15 = 168;
        num16 = 195;
        num17 = 255;
        break;
      case 7:
        num15 = 167;
        num16 = 224;
        num17 = 255;
        break;
      case 8:
        num15 = 168;
        num16 = 255;
        num17 = 252;
        break;
      case 9:
        num15 = 162;
        num16 = 255;
        num17 = 233;
        break;
      case 10:
        num15 = 158;
        num16 = 255;
        num17 = 198;
        break;
      case 11:
        num15 = 207;
        num16 = 255;
        num17 = 173;
        break;
      case 12:
        num15 = 255;
        num16 = 213;
        num17 = 186;
        break;
      case 13:
        num15 = 255;
        num16 = 192;
        num17 = 182;
        break;
      }
      R = num15 / 255;
      G = num16 / 255;
      B = num17 / 255;
      break;
    }
    case 718:
      if (!scene.dayTime && !solidAbove(world, x, y))
      {
        R = localRandom.NextFloat() * 0.04 + 0.1 + scene.DiscoR / 800;
        G = localRandom.NextFloat() * 0.04 + 0.1 + scene.DiscoG / 800;
        B = localRandom.NextFloat() * 0.04 + 0.1 + scene.DiscoB / 800;
      }
      break;
    case 717:
    {
      var num12 = 0.55;
      num12 += (270 - scene.mouseTextColor) / 800;
      num12 += localRandom.NextFloat() * 0.03;
      num12 *= 0.5;
      R = num12 * 1.1;
      G = num12 * 0.4;
      B = num12 * 0.1;
      break;
    }
    case 429:
    {
      var num8 = idiv(frameX, 18);
      var flag2 = num8 % 2 >= 1;
      var flag3 = num8 % 4 >= 2;
      var flag4 = num8 % 8 >= 4;
      var flag5 = num8 % 16 >= 8;
      if (flag2)
      {
        R += 0.5;
      }
      if (flag3)
      {
        G += 0.5;
      }
      if (flag4)
      {
        B += 0.5;
      }
      if (flag5)
      {
        R += 0.2;
        G += 0.2;
      }
      break;
    }
    case 286:
    case 619:
      R = 0.1;
      G = 0.2;
      B = 0.7;
      break;
    case 620:
    {
      var color = colorBytes(hsl(scene.globalTimeWrappedHourly * 0.5 % 1, 1, 0.5), 230);
      color = color.map(v => Math.trunc(v * 0.4));
      R = color[0] / 255;
      G = color[1] / 255;
      B = color[2] / 255;
      break;
    }
    case 582:
    case 598:
      R = 0.7;
      G = 0.2;
      B = 0.1;
      break;
    case 270:
      R = 0.73;
      G = 1;
      B = 0.41;
      break;
    case 271:
      R = 0.45;
      G = 0.95;
      B = 1;
      break;
    case 581:
      R = 1;
      G = 0.75;
      B = 0.5;
      break;
    case 660:
      [R, G, B] = torchColor(23, scene);
      break;
    case 572:
      switch (idiv(frameY, 36))
      {
      case 0:
        R = 0.9;
        G = 0.5;
        B = 0.7;
        break;
      case 1:
        R = 0.7;
        G = 0.55;
        B = 0.96;
        break;
      case 2:
        R = 0.45;
        G = 0.96;
        B = 0.95;
        break;
      case 3:
        R = 0.5;
        G = 0.96;
        B = 0.62;
        break;
      case 4:
        R = 0.47;
        G = 0.69;
        B = 0.95;
        break;
      case 5:
        R = 0.92;
        G = 0.57;
        B = 0.51;
        break;
      }
      break;
    case 262:
      R = 0.75;
      B = 0.75;
      break;
    case 263:
      R = 0.75;
      G = 0.75;
      break;
    case 264:
      B = 0.75;
      break;
    case 265:
      G = 0.75;
      break;
    case 266:
      R = 0.75;
      break;
    case 267:
      R = 0.75;
      G = 0.75;
      B = 0.75;
      break;
    case 268:
      R = 0.75;
      G = 0.375;
      break;
    case 237:
      R = 0.1;
      G = 0.1;
      break;
    case 238:
      if (lightColor[0] < 0.5)
      {
        lightColor[0] = 0.5;
      }
      if (lightColor[2] < 0.5)
      {
        lightColor[2] = 0.5;
      }
      break;
    case 235:
      if (lightColor[0] < 0.6)
      {
        lightColor[0] = 0.6;
      }
      if (lightColor[1] < 0.6)
      {
        lightColor[1] = 0.6;
      }
      break;
    case 405:
      if (frameX < 54)
      {
        var num26 = localRandom.Next(28, 42) * 0.005;
        num26 += (270 - scene.mouseTextColor) / 700;
        switch (idiv(frameX, 54))
        {
        case 1:
          R = 0.7;
          G = 1;
          B = 0.5;
          break;
        case 2:
          R = 0.5 * scene.demonTorch + 1 * (1 - scene.demonTorch);
          G = 0.3;
          B = 1 * scene.demonTorch + 0.5 * (1 - scene.demonTorch);
          break;
        case 3:
          R = 0.45;
          G = 0.75;
          B = 1;
          break;
        case 4:
          R = 1.15;
          G = 1.15;
          B = 0.5;
          break;
        case 5:
          R = scene.DiscoR / 255;
          G = scene.DiscoG / 255;
          B = scene.DiscoB / 255;
          break;
        default:
          R = 0.9;
          G = 0.3;
          B = 0.1;
          break;
        }
        R += num26;
        G += num26;
        B += num26;
      }
      break;
    case 215:
      if (frameY < 36)
      {
        var num25 = localRandom.Next(28, 42) * 0.005;
        num25 += (270 - scene.mouseTextColor) / 700;
        switch (idiv(frameX, 54))
        {
        case 1:
          R = 0.7;
          G = 1;
          B = 0.5;
          break;
        case 2:
          R = 0.5 * scene.demonTorch + 1 * (1 - scene.demonTorch);
          G = 0.3;
          B = 1 * scene.demonTorch + 0.5 * (1 - scene.demonTorch);
          break;
        case 3:
          R = 0.45;
          G = 0.75;
          B = 1;
          break;
        case 4:
          R = 1.15;
          G = 1.15;
          B = 0.5;
          break;
        case 5:
          R = scene.DiscoR / 255;
          G = scene.DiscoG / 255;
          B = scene.DiscoB / 255;
          break;
        case 6:
          R = 0.75;
          G = 1.2824999;
          B = 1.2;
          break;
        case 7:
          R = 0.95;
          G = 0.65;
          B = 1.3;
          break;
        case 8:
          R = 1.4;
          G = 0.85;
          B = 0.55;
          break;
        case 9:
          R = 0.25;
          G = 1.3;
          B = 0.8;
          break;
        case 10:
          R = 0.95;
          G = 0.4;
          B = 1.4;
          break;
        case 11:
          R = 1.4;
          G = 0.7;
          B = 0.5;
          break;
        case 12:
          R = 1.25;
          G = 0.6;
          B = 1.2;
          break;
        case 13:
          R = 0.75;
          G = 1.45;
          B = 0.9;
          break;
        case 14:
          R = 0.25;
          G = 0.65;
          B = 1;
          break;
        case 15:
          [R, G, B] = torchColor(23, scene);
          break;
        default:
          R = 0.9;
          G = 0.3;
          B = 0.1;
          break;
        }
        R += num25;
        G += num25;
        B += num25;
      }
      break;
    case 92:
      if (frameY <= 18 && frameX == 0)
      {
        R = 1;
        G = 1;
        B = 1;
      }
      break;
    case 592:
      if (frameY > 0)
      {
        var num24 = localRandom.Next(28, 42) * 0.005;
        num24 += (270 - scene.mouseTextColor) / 700;
        R = 1.35;
        G = 0.45;
        B = 0.15;
        R += num24;
        G += num24;
        B += num24;
      }
      break;
    case 593:
      if (frameX < 18)
      {
        R = 0.8;
        G = 0.3;
        B = 0.1;
      }
      break;
    case 594:
      if (frameX < 36)
      {
        R = 0.8;
        G = 0.3;
        B = 0.1;
      }
      break;
    case 548:
      if (idiv(frameX, 54) >= 7)
      {
        R = 0.7;
        G = 0.3;
        B = 0.2;
      }
      break;
    case 613:
    case 614:
      R = 0.7;
      G = 0.3;
      B = 0.2;
      break;
    case 93:
      if (frameX != 0)
      {
        break;
      }
      switch (idiv(frameY, 54))
      {
      case 1:
        R = 0.95;
        G = 0.95;
        B = 0.5;
        break;
      case 2:
        R = 0.85;
        G = 0.6;
        B = 1;
        break;
      case 3:
        R = 0.75;
        G = 1;
        B = 0.6;
        break;
      case 4:
      case 5:
        R = 0.75;
        G = 0.85;
        B = 1;
        break;
      case 6:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 7:
        R = 1;
        G = 0.97;
        B = 0.85;
        break;
      case 9:
        R = 1;
        G = 1;
        B = 0.7;
        break;
      case 10:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 12:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 13:
        R = 1;
        G = 1;
        B = 0.6;
        break;
      case 14:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 18:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 19:
        if (paint == 0)
        {
          R = 0.37;
          G = 0.8;
          B = 1;
        }
        else
        {
          flag = true;
        }
        break;
      case 20:
        R = 0;
        G = 0.9;
        B = 1;
        break;
      case 21:
        R = 0.25;
        G = 0.7;
        B = 1;
        break;
      case 23:
        R = 0.5 * scene.demonTorch + 1 * (1 - scene.demonTorch);
        G = 0.3;
        B = 1 * scene.demonTorch + 0.5 * (1 - scene.demonTorch);
        break;
      case 24:
        R = 0.35;
        G = 0.5;
        B = 0.3;
        break;
      case 25:
        R = 0.34;
        G = 0.4;
        B = 0.31;
        break;
      case 26:
        R = 0.25;
        G = 0.32;
        B = 0.5;
        break;
      case 29:
        R = 0.9;
        G = 0.75;
        B = 1;
        break;
      case 30:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 31:
      {
        var vector10 = scaleRgb(hsl(scene.demonTorch * 0.12 + 0.69, 1, 0.75), 1.2 / 255);
        R = vector10[0];
        G = vector10[1];
        B = vector10[2];
        break;
      }
      case 32:
        R = 1;
        G = 0.97;
        B = 0.85;
        break;
      case 33:
        R = 0.55;
        G = 0.45;
        B = 0.95;
        break;
      case 34:
        R = 1;
        G = 0.6;
        B = 0.1;
        break;
      case 35:
        R = 0.3;
        G = 0.75;
        B = 0.55;
        break;
      case 36:
        R = 0.9;
        G = 0.55;
        B = 0.7;
        break;
      case 37:
        R = 0.55;
        G = 0.85;
        B = 1;
        break;
      case 38:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 39:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 40:
        R = 0.4;
        G = 0.8;
        B = 0.9;
        break;
      case 41:
        R = 1;
        G = 1;
        B = 1;
        break;
      case 42:
        R = 0.95;
        G = 0.5;
        B = 0.4;
        break;
      case 43:
      {
        var vector9 = shimmerColor(x, y, scene.timeForVisualEffects, 1.5);
        R = clamp(vector9[0], 0, 1);
        G = clamp(vector9[1], 0, 1);
        B = clamp(vector9[2], 0, 1);
        break;
      }
      case 44:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 45:
        R = 1;
        G = 2 / 3;
        B = 198 / 255;
        break;
      case 46:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 47:
        R = 243 / 255;
        G = 231 / 255;
        B = 92 / 255;
        break;
      case 48:
        R = 162 / 255;
        G = 128 / 255;
        B = 1;
        break;
      case 49:
        R = 1;
        G = 100 / 255;
        B = 100 / 255;
        break;
      case 50:
        R = 190 / 255;
        G = 190 / 255;
        B = 1;
        break;
      case 51:
        R = 2 / 3;
        G = 180 / 255;
        B = 1;
        break;
      case 52:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 53:
        R = 1;
        G = 0.95;
        B = 0.75;
        break;
      case 54:
        R = 1;
        G = 0.85499996;
        B = 0.585;
        break;
      case 55:
        R = 0.5;
        G = 0.9;
        B = 1;
        flag = true;
        break;
      case 56:
        R = 1;
        G = 0.9;
        B = 0.9;
        break;
      case 57:
        R = 180 / 255;
        G = 230 / 255;
        B = 1;
        break;
      case 58:
        R = 150 / 255;
        G = 235 / 255;
        B = 245 / 255;
        break;
      case 59:
        R = 2 / 3;
        G = 245 / 255;
        B = 1;
        break;
      case 60:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 61:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 62:
        R = 235 / 255;
        G = 105 / 255;
        B = 1;
        break;
      case 63:
        R = 190 / 255;
        G = 190 / 255;
        B = 1;
        break;
      case 64:
        R = 215 / 255;
        G = 175 / 255;
        B = 245 / 255;
        break;
      default:
        R = 1;
        G = 0.97;
        B = 0.85;
        break;
      }
      break;
    case 96:
      if (frameX >= 36)
      {
        R = 0.5;
        G = 0.35;
        B = 0.1;
      }
      break;
    case 98:
      if (frameY == 0)
      {
        R = 1;
        G = 0.97;
        B = 0.85;
      }
      break;
    case 4:
      if (frameX < 66)
      {
        [R, G, B] = torchColor(idiv(frameY, 22), scene);
      }
      break;
    case 372:
      if (frameX == 0)
      {
        R = 0.9;
        G = 0.1;
        B = 0.75;
      }
      break;
    case 646:
      if (frameX == 0)
      {
        R = 0.2;
        G = 0.3;
        B = 0.32;
      }
      break;
    case 33:
      if (frameX != 0)
      {
        break;
      }
      switch (idiv(frameY, 22))
      {
      case 0:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 1:
        R = 0.55;
        G = 0.85;
        B = 0.35;
        break;
      case 2:
        R = 0.65;
        G = 0.95;
        B = 0.5;
        break;
      case 3:
        R = 0.2;
        G = 0.75;
        B = 1;
        break;
      case 5:
        R = 0.85;
        G = 0.6;
        B = 1;
        break;
      case 7:
      case 8:
        R = 0.75;
        G = 0.85;
        B = 1;
        break;
      case 9:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 10:
        R = 1;
        G = 0.97;
        B = 0.85;
        break;
      case 14:
        R = 1;
        G = 1;
        B = 0.6;
        break;
      case 15:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 18:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 19:
        if (paint == 0)
        {
          R = 0.37;
          G = 0.8;
          B = 1;
        }
        else
        {
          flag = true;
        }
        break;
      case 20:
        R = 0;
        G = 0.9;
        B = 1;
        break;
      case 21:
        R = 0.25;
        G = 0.7;
        B = 1;
        break;
      case 23:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 24:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 25:
        R = 0.5 * scene.demonTorch + 1 * (1 - scene.demonTorch);
        G = 0.3;
        B = 1 * scene.demonTorch + 0.5 * (1 - scene.demonTorch);
        break;
      case 28:
        R = 0.9;
        G = 0.75;
        B = 1;
        break;
      case 29:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 30:
      {
        var vector8 = scaleRgb(hsl(scene.demonTorch * 0.12 + 0.69, 1, 0.75), 1.2 / 255);
        R = vector8[0];
        G = vector8[1];
        B = vector8[2];
        break;
      }
      case 31:
        R = 1;
        G = 0.97;
        B = 0.85;
        break;
      case 32:
        R = 0.55;
        G = 0.45;
        B = 0.95;
        break;
      case 33:
        R = 1;
        G = 0.6;
        B = 0.1;
        break;
      case 34:
        R = 0.3;
        G = 0.75;
        B = 0.55;
        break;
      case 35:
        R = 0.9;
        G = 0.55;
        B = 0.7;
        break;
      case 36:
        R = 0.55;
        G = 0.85;
        B = 1;
        break;
      case 37:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 38:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 39:
        R = 0.4;
        G = 0.8;
        B = 0.9;
        break;
      case 40:
        R = 1;
        G = 1;
        B = 1;
        break;
      case 41:
        R = 0.95;
        G = 0.5;
        B = 0.4;
        break;
      case 42:
      {
        var vector7 = shimmerColor(x, y, scene.timeForVisualEffects, 1.5);
        R = clamp(vector7[0], 0, 1);
        G = clamp(vector7[1], 0, 1);
        B = clamp(vector7[2], 0, 1);
        break;
      }
      case 43:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 44:
        R = 1;
        G = 2 / 3;
        B = 198 / 255;
        break;
      case 45:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 46:
        R = 243 / 255;
        G = 231 / 255;
        B = 92 / 255;
        break;
      case 47:
        R = 162 / 255;
        G = 128 / 255;
        B = 1;
        break;
      case 48:
        R = 1;
        G = 100 / 255;
        B = 100 / 255;
        break;
      case 49:
        R = 190 / 255;
        G = 190 / 255;
        B = 1;
        break;
      case 50:
        R = 2 / 3;
        G = 180 / 255;
        B = 1;
        break;
      case 51:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 52:
        R = 1;
        G = 0.95;
        B = 0.75;
        break;
      case 53:
        R = 1;
        G = 0.85499996;
        B = 0.585;
        break;
      case 54:
        R = 0.5;
        G = 0.9;
        B = 1;
        flag = true;
        break;
      case 55:
        R = 1;
        G = 0.9;
        B = 0.9;
        break;
      case 56:
        R = 180 / 255;
        G = 230 / 255;
        B = 1;
        break;
      case 57:
        R = 150 / 255;
        G = 235 / 255;
        B = 245 / 255;
        break;
      case 58:
        R = 2 / 3;
        G = 245 / 255;
        B = 1;
        break;
      case 59:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 60:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 61:
        R = 235 / 255;
        G = 105 / 255;
        B = 1;
        break;
      case 62:
        R = 190 / 255;
        G = 190 / 255;
        B = 1;
        break;
      case 63:
        R = 215 / 255;
        G = 175 / 255;
        B = 245 / 255;
        break;
      default:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      }
      break;
    case 174:
      if (frameX == 0)
      {
        R = 1;
        G = 0.95;
        B = 0.65;
      }
      break;
    case 100:
    case 173:
      if (frameX >= 36)
      {
        break;
      }
      switch (idiv(frameY, 36))
      {
      case 1:
        R = 0.95;
        G = 0.95;
        B = 0.5;
        break;
      case 2:
        R = 0.85;
        G = 0.6;
        B = 1;
        break;
      case 3:
        R = 1;
        G = 0.6;
        B = 0.6;
        break;
      case 5:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 6:
      case 7:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 8:
        R = 1;
        G = 0.97;
        B = 0.85;
        break;
      case 9:
        R = 0.75;
        G = 0.85;
        B = 1;
        break;
      case 11:
        R = 1;
        G = 1;
        B = 0.7;
        break;
      case 12:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 13:
        R = 1;
        G = 1;
        B = 0.6;
        break;
      case 14:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 18:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 19:
        if (paint == 0)
        {
          R = 0.37;
          G = 0.8;
          B = 1;
        }
        else
        {
          flag = true;
        }
        break;
      case 20:
        R = 0;
        G = 0.9;
        B = 1;
        break;
      case 21:
        R = 0.25;
        G = 0.7;
        B = 1;
        break;
      case 25:
        R = 0.5 * scene.demonTorch + 1 * (1 - scene.demonTorch);
        G = 0.3;
        B = 1 * scene.demonTorch + 0.5 * (1 - scene.demonTorch);
        break;
      case 22:
        R = 0.35;
        G = 0.5;
        B = 0.3;
        break;
      case 23:
        R = 0.34;
        G = 0.4;
        B = 0.31;
        break;
      case 24:
        R = 0.25;
        G = 0.32;
        B = 0.5;
        break;
      case 29:
        R = 0.9;
        G = 0.75;
        B = 1;
        break;
      case 30:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 31:
      {
        var vector6 = scaleRgb(hsl(scene.demonTorch * 0.12 + 0.69, 1, 0.75), 1.2 / 255);
        R = vector6[0];
        G = vector6[1];
        B = vector6[2];
        break;
      }
      case 32:
        R = 1;
        G = 0.97;
        B = 0.85;
        break;
      case 33:
        R = 0.55;
        G = 0.45;
        B = 0.95;
        break;
      case 34:
        R = 1;
        G = 0.6;
        B = 0.1;
        break;
      case 35:
        R = 0.3;
        G = 0.75;
        B = 0.55;
        break;
      case 36:
        R = 0.9;
        G = 0.55;
        B = 0.7;
        break;
      case 37:
        R = 0.55;
        G = 0.85;
        B = 1;
        break;
      case 38:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 39:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 40:
        R = 0.4;
        G = 0.8;
        B = 0.9;
        break;
      case 41:
        R = 1;
        G = 1;
        B = 1;
        break;
      case 42:
        R = 0.95;
        G = 0.5;
        B = 0.4;
        break;
      case 43:
      {
        var vector5 = shimmerColor(x, y, scene.timeForVisualEffects, 1.5);
        R = clamp(vector5[0], 0, 1);
        G = clamp(vector5[1], 0, 1);
        B = clamp(vector5[2], 0, 1);
        break;
      }
      case 44:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 45:
        R = 1;
        G = 2 / 3;
        B = 198 / 255;
        break;
      case 46:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 47:
        R = 243 / 255;
        G = 231 / 255;
        B = 92 / 255;
        break;
      case 48:
        R = 162 / 255;
        G = 128 / 255;
        B = 1;
        break;
      case 49:
        R = 1;
        G = 100 / 255;
        B = 100 / 255;
        break;
      case 50:
        R = 190 / 255;
        G = 190 / 255;
        B = 1;
        break;
      case 51:
        R = 2 / 3;
        G = 180 / 255;
        B = 1;
        break;
      case 52:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 53:
        R = 1;
        G = 0.95;
        B = 0.75;
        break;
      case 54:
        R = 1;
        G = 0.85499996;
        B = 0.585;
        break;
      case 55:
        R = 0.5;
        G = 0.9;
        B = 1;
        flag = true;
        break;
      case 56:
        R = 1;
        G = 0.9;
        B = 0.9;
        break;
      case 57:
        R = 180 / 255;
        G = 230 / 255;
        B = 1;
        break;
      case 58:
        R = 150 / 255;
        G = 235 / 255;
        B = 245 / 255;
        break;
      case 59:
        R = 2 / 3;
        G = 245 / 255;
        B = 1;
        break;
      case 60:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 61:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 62:
        R = 235 / 255;
        G = 105 / 255;
        B = 1;
        break;
      case 63:
        R = 190 / 255;
        G = 190 / 255;
        B = 1;
        break;
      case 64:
        R = 215 / 255;
        G = 175 / 255;
        B = 245 / 255;
        break;
      default:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      }
      break;
    case 34:
    {
      if (frameX % 108 >= 54)
      {
        break;
      }
      var num23 = idiv(frameY, 54);
      switch (num23 + 37 * (idiv(frameX, 108)))
      {
      case 7:
        R = 0.95;
        G = 0.95;
        B = 0.5;
        break;
      case 8:
        R = 0.85;
        G = 0.6;
        B = 1;
        break;
      case 9:
        R = 1;
        G = 0.6;
        B = 0.6;
        break;
      case 12:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 13:
        R = 1;
        G = 0.97;
        B = 0.85;
        break;
      case 11:
      case 17:
        R = 0.75;
        G = 0.85;
        B = 1;
        break;
      case 15:
        R = 1;
        G = 1;
        B = 0.7;
        break;
      case 16:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 18:
        R = 1;
        G = 1;
        B = 0.6;
        break;
      case 19:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 23:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 24:
        if (paint == 0)
        {
          R = 0.37;
          G = 0.8;
          B = 1;
        }
        else
        {
          flag = true;
        }
        break;
      case 25:
        R = 0;
        G = 0.9;
        B = 1;
        break;
      case 26:
        R = 0.25;
        G = 0.7;
        B = 1;
        break;
      case 27:
        R = 0.55;
        G = 0.85;
        B = 0.35;
        break;
      case 28:
        R = 0.65;
        G = 0.95;
        B = 0.5;
        break;
      case 29:
        R = 0.2;
        G = 0.75;
        B = 1;
        break;
      case 30:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 32:
        R = 0.5 * scene.demonTorch + 1 * (1 - scene.demonTorch);
        G = 0.3;
        B = 1 * scene.demonTorch + 0.5 * (1 - scene.demonTorch);
        break;
      case 35:
        R = 0.9;
        G = 0.75;
        B = 1;
        break;
      case 36:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 37:
      {
        var vector4 = scaleRgb(hsl(scene.demonTorch * 0.12 + 0.69, 1, 0.75), 1.2 / 255);
        R = vector4[0];
        G = vector4[1];
        B = vector4[2];
        break;
      }
      case 38:
        R = 1;
        G = 0.97;
        B = 0.85;
        break;
      case 39:
        R = 0.55;
        G = 0.45;
        B = 0.95;
        break;
      case 40:
        R = 1;
        G = 0.6;
        B = 0.1;
        break;
      case 41:
        R = 0.3;
        G = 0.75;
        B = 0.55;
        break;
      case 42:
        R = 0.9;
        G = 0.55;
        B = 0.7;
        break;
      case 43:
        R = 0.55;
        G = 0.85;
        B = 1;
        break;
      case 44:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 45:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 46:
        R = 0.4;
        G = 0.8;
        B = 0.9;
        break;
      case 47:
        R = 1;
        G = 1;
        B = 1;
        break;
      case 48:
        R = 0.95;
        G = 0.5;
        B = 0.4;
        break;
      case 49:
      {
        var vector3 = shimmerColor(x, y, scene.timeForVisualEffects, 1.5);
        R = clamp(vector3[0], 0, 1);
        G = clamp(vector3[1], 0, 1);
        B = clamp(vector3[2], 0, 1);
        break;
      }
      case 50:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 51:
        R = 1;
        G = 2 / 3;
        B = 198 / 255;
        break;
      case 52:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 53:
        R = 243 / 255;
        G = 231 / 255;
        B = 92 / 255;
        break;
      case 54:
        R = 162 / 255;
        G = 128 / 255;
        B = 1;
        break;
      case 55:
        R = 1;
        G = 100 / 255;
        B = 100 / 255;
        break;
      case 56:
        R = 190 / 255;
        G = 190 / 255;
        B = 1;
        break;
      case 57:
        R = 2 / 3;
        G = 180 / 255;
        B = 1;
        break;
      case 58:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 59:
        R = 1;
        G = 0.95;
        B = 0.75;
        break;
      case 60:
        R = 1;
        G = 0.85499996;
        B = 0.585;
        break;
      case 61:
        R = 0.5;
        G = 0.9;
        B = 1;
        flag = true;
        break;
      case 62:
        R = 1;
        G = 0.9;
        B = 0.9;
        break;
      case 63:
        R = 180 / 255;
        G = 230 / 255;
        B = 1;
        break;
      case 64:
        R = 150 / 255;
        G = 235 / 255;
        B = 245 / 255;
        break;
      case 65:
        R = 2 / 3;
        G = 245 / 255;
        B = 1;
        break;
      case 66:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 67:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 68:
        R = 235 / 255;
        G = 105 / 255;
        B = 1;
        break;
      case 69:
        R = 190 / 255;
        G = 190 / 255;
        B = 1;
        break;
      case 70:
        R = 215 / 255;
        G = 175 / 255;
        B = 245 / 255;
        break;
      default:
        R = 1;
        G = 0.95;
        B = 0.8;
        break;
      }
      break;
    }
    case 35:
      if (frameX < 36)
      {
        R = 0.75;
        G = 0.6;
        B = 0.3;
      }
      break;
    case 95:
      if (frameX < 36)
      {
        R = 1;
        G = 0.95;
        B = 0.8;
      }
      break;
    case 17:
    case 133:
    case 302:
      R = 0.83;
      G = 0.6;
      B = 0.5;
      break;
    case 77:
      R = 0.75;
      G = 0.45;
      B = 0.25;
      break;
    case 37:
    {
      var num22 = localRandom.Next(95, 106) * 0.01;
      R = 0.56 * num22;
      G = 0.43 * num22;
      B = 0.15 * num22;
      break;
    }
    case 22:
    case 140:
      if (paint != 27 && paint != 26)
      {
        R = 0.12;
      }
      G = 0.07;
      B = 0.32;
      break;
    case 171:
      if (frameX < 10)
      {
        x -= frameX;
        y -= frameY;
      }
      switch ((frameY & 0x3C00) >> 10)
      {
      case 1:
        R = 0.1;
        G = 0.1;
        B = 0.1;
        break;
      case 2:
        R = 0.2;
        break;
      case 3:
        G = 0.2;
        break;
      case 4:
        B = 0.2;
        break;
      case 5:
        R = 0.125;
        G = 0.125;
        break;
      case 6:
        R = 0.2;
        G = 0.1;
        break;
      case 7:
        R = 0.125;
        G = 0.125;
        break;
      case 8:
        R = 0.08;
        G = 0.175;
        break;
      case 9:
        G = 0.125;
        B = 0.125;
        break;
      case 10:
        R = 0.125;
        B = 0.125;
        break;
      case 11:
        R = 0.1;
        G = 0.1;
        B = 0.2;
        break;
      default:
        R = (G = (B = 0));
        break;
      }
      R *= 0.5;
      G *= 0.5;
      B *= 0.5;
      break;
    case 204:
    case 347:
      if (paint != 27 && paint != 26)
      {
        R = 0.35;
      }
      break;
    case 42:
      if (frameX != 0)
      {
        break;
      }
      switch (idiv(frameY, 36))
      {
      case 0:
        R = 0.7;
        G = 0.65;
        B = 0.55;
        break;
      case 1:
        R = 0.9;
        G = 0.75;
        B = 0.6;
        break;
      case 2:
        R = 0.8;
        G = 0.6;
        B = 0.6;
        break;
      case 3:
        R = 0.65;
        G = 0.5;
        B = 0.2;
        break;
      case 4:
        R = 0.5;
        G = 0.7;
        B = 0.4;
        break;
      case 5:
        R = 0.9;
        G = 0.4;
        B = 0.2;
        break;
      case 6:
        R = 0.7;
        G = 0.75;
        B = 0.3;
        break;
      case 7:
      {
        var num13 = scene.demonTorch * 0.2;
        R = 0.9 - num13;
        G = 0.9 - num13;
        B = 0.7 + num13;
        break;
      }
      case 8:
        R = 0.75;
        G = 0.6;
        B = 0.3;
        break;
      case 9:
        R = 1;
        G = 0.3;
        B = 0.5;
        B += scene.demonTorch * 0.2;
        R -= scene.demonTorch * 0.1;
        G -= scene.demonTorch * 0.2;
        break;
      case 11:
        R = 0.85;
        G = 0.6;
        B = 1;
        break;
      case 14:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 15:
      case 16:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 17:
        R = 1;
        G = 0.97;
        B = 0.85;
        break;
      case 18:
        R = 0.75;
        G = 0.85;
        B = 1;
        break;
      case 21:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 22:
        R = 1;
        G = 1;
        B = 0.6;
        break;
      case 23:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 27:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 28:
        if (paint == 0)
        {
          R = 0.37;
          G = 0.8;
          B = 1;
        }
        else
        {
          flag = true;
        }
        break;
      case 29:
        R = 0;
        G = 0.9;
        B = 1;
        break;
      case 30:
        R = 0.25;
        G = 0.7;
        B = 1;
        break;
      case 32:
        R = 0.5 * scene.demonTorch + 1 * (1 - scene.demonTorch);
        G = 0.3;
        B = 1 * scene.demonTorch + 0.5 * (1 - scene.demonTorch);
        break;
      case 35:
        R = 0.7;
        G = 0.6;
        B = 0.9;
        break;
      case 36:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 37:
      {
        var vector2 = scaleRgb(hsl(scene.demonTorch * 0.12 + 0.69, 1, 0.75), 1.2 / 255);
        R = vector2[0];
        G = vector2[1];
        B = vector2[2];
        break;
      }
      case 38:
        R = 1;
        G = 0.97;
        B = 0.85;
        break;
      case 39:
        R = 0.55;
        G = 0.45;
        B = 0.95;
        break;
      case 40:
        R = 1;
        G = 0.6;
        B = 0.1;
        break;
      case 41:
        R = 0.3;
        G = 0.75;
        B = 0.55;
        break;
      case 42:
        R = 0.9;
        G = 0.55;
        B = 0.7;
        break;
      case 43:
        R = 0.55;
        G = 0.85;
        B = 1;
        break;
      case 44:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 45:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 46:
        R = 0.4;
        G = 0.8;
        B = 0.9;
        break;
      case 47:
        R = 1;
        G = 1;
        B = 1;
        break;
      case 48:
        R = 0.95;
        G = 0.5;
        B = 0.4;
        break;
      case 49:
      {
        var vector = shimmerColor(x, y, scene.timeForVisualEffects, 1.5);
        R = clamp(vector[0], 0, 1);
        G = clamp(vector[1], 0, 1);
        B = clamp(vector[2], 0, 1);
        break;
      }
      case 50:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 51:
        R = 1;
        G = 2 / 3;
        B = 198 / 255;
        break;
      case 52:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 53:
        R = 243 / 255;
        G = 231 / 255;
        B = 92 / 255;
        break;
      case 54:
        R = 162 / 255;
        G = 128 / 255;
        B = 1;
        break;
      case 55:
        R = 1;
        G = 100 / 255;
        B = 100 / 255;
        break;
      case 56:
        R = 190 / 255;
        G = 190 / 255;
        B = 1;
        break;
      case 57:
        R = 2 / 3;
        G = 180 / 255;
        B = 1;
        break;
      case 58:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 59:
        R = 1;
        G = 0.95;
        B = 0.75;
        break;
      case 60:
        R = 1;
        G = 0.85499996;
        B = 0.585;
        break;
      case 61:
        R = 0.5;
        G = 0.9;
        B = 1;
        flag = true;
        break;
      case 62:
        R = 1;
        G = 0.9;
        B = 0.9;
        break;
      case 63:
        R = 180 / 255;
        G = 230 / 255;
        B = 1;
        break;
      case 64:
        R = 150 / 255;
        G = 235 / 255;
        B = 245 / 255;
        break;
      case 65:
        R = 2 / 3;
        G = 245 / 255;
        B = 1;
        break;
      case 66:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 67:
        R = 1;
        G = 0.95;
        B = 0.65;
        break;
      case 68:
        R = 235 / 255;
        G = 105 / 255;
        B = 1;
        break;
      case 69:
        R = 190 / 255;
        G = 190 / 255;
        B = 1;
        break;
      case 70:
        R = 215 / 255;
        G = 175 / 255;
        B = 245 / 255;
        break;
      default:
        R = 1;
        G = 1;
        B = 1;
        break;
      }
      break;
    case 49:
      if (frameX == 0)
      {
        R = 0;
        G = 0.35;
        B = 0.8;
      }
      break;
    case 519:
      if (frameY == 90)
      {
        if (paint == 0)
        {
          var num11 = localRandom.Next(28, 42) * 0.005;
          num11 += (270 - scene.mouseTextColor) / 1000;
          R = 0.1;
          G = 0.2 + num11 / 2;
          B = 0.7 + num11;
        }
        else
        {
          flag = true;
        }
      }
      break;
    case 70:
    case 71:
    case 72:
    case 190:
    case 348:
    case 349:
    case 528:
    case 578:
      if (type != 349 || frameX >= 36)
      {
        var num10 = localRandom.Next(28, 42) * 0.005;
        num10 += (270 - scene.mouseTextColor) / 1000;
        if (paint == 0)
        {
          R = 0;
          G = 0.2 + num10 / 2;
          B = 1;
        }
        else
        {
          flag = true;
        }
      }
      break;
    case 739:
      R = 0.35;
      G = 0.63;
      B = 0.7;
      flag = true;
      break;
    case 350:
    {
      var num9 = scene.timeForVisualEffects * 0.08;
      B = (G = (R = ((0.0 - Math.cos((Math.trunc(num9 / 6.283) % 3 == 1) ? num9 : 0.0)) * 0.1 + 0.1)));
      break;
    }
    case 61:
    case 703:
      if (frameX == 144)
      {
        var num6 = 1 + (270 - scene.mouseTextColor) / 400;
        var num7 = 0.8 - (270 - scene.mouseTextColor) / 400;
        R = 0.42 * num7;
        G = 0.81 * num6;
        B = 0.52 * num7;
      }
      break;
    case 26:
    case 31:
    case 695:
    case 696:
      if (((type == 31 || type == 696) && frameX >= 36) || ((type == 26 || type == 695) && frameX >= 54))
      {
        var num4 = localRandom.Next(-5, 6) * 0.0025;
        R = 0.5 + num4 * 2;
        G = 0.2 + num4;
        B = 0.1;
      }
      else
      {
        var num5 = localRandom.Next(-5, 6) * 0.0025;
        R = 0.31 + num5;
        G = 0.1;
        B = 0.44 + num5 * 2;
      }
      break;
    case 699:
      R = 0.4;
      G = 0.2;
      B = 0.15;
      break;
    case 84:
    {
      var num2 = idiv(frameX, 18);
      var num3 = 0;
      switch (num2)
      {
      case 2:
        num3 = (270 - scene.mouseTextColor) / 400;
        if (num3 > 1)
        {
          num3 = 1;
        }
        else if (num3 < 0)
        {
          num3 = 0;
        }
        R = num3 * 1.4;
        G = num3 * 1.2;
        B = num3 / 2;
        break;
      case 5:
        num3 = 0.9;
        R = num3;
        G = num3 * 0.8;
        B = num3 * 0.2;
        break;
      case 6:
        num3 = 0.08;
        G = num3 * 0.8;
        B = num3;
        break;
      }
      break;
    }
    case 83:
      if (frameX == 18 && !scene.dayTime)
      {
        R = 0.1;
        G = 0.4;
        B = 0.6;
      }
      if (frameX == 90 && !scene.raining && scene.time > 40500.0)
      {
        R = 0.9;
        G = 0.72;
        B = 0.18;
      }
      break;
    case 126:
      if (frameX < 36)
      {
        R = scene.DiscoR / 255;
        G = scene.DiscoG / 255;
        B = scene.DiscoB / 255;
      }
      break;
    case 125:
    {
      var num = localRandom.Next(28, 42) * 0.01;
      num += (270 - scene.mouseTextColor) / 800;
      G = (lightColor[1] = 0.3 * num);
      B = (lightColor[2] = 0.6 * num);
      break;
    }
    case 129:
      switch (idiv(frameX, 18) % 3)
      {
      case 0:
        R = 0;
        G = 0.05;
        B = 0.25;
        break;
      case 1:
        R = 0.2;
        G = 0;
        B = 0.15;
        break;
      case 2:
        R = 0.1;
        G = 0;
        B = 0.2;
        break;
      }
      break;
    case 149:
      if (frameX <= 36)
      {
        switch (idiv(frameX, 18))
        {
        case 0:
          R = 0.1;
          G = 0.2;
          B = 0.5;
          break;
        case 1:
          R = 0.5;
          G = 0.1;
          B = 0.1;
          break;
        case 2:
          R = 0.2;
          G = 0.5;
          B = 0.1;
          break;
        }
        R *= localRandom.Next(970, 1031) * 0.001;
        G *= localRandom.Next(970, 1031) * 0.001;
        B *= localRandom.Next(970, 1031) * 0.001;
      }
      break;
    case 160:
      R = scene.DiscoR / 255 * 0.25;
      G = scene.DiscoG / 255 * 0.25;
      B = scene.DiscoB / 255 * 0.25;
      break;
    case 354:
      R = 0.65;
      G = 0.35;
      B = 0.15;
      break;
  }
  // 此 flag 是发光规则中的油漆门，独立于 fullbright 涂层。
  return flag && paint ? paintColor(paint).slice(0, 3).map(v => v / 255) : [R, G, B];
}

export function wallEmission(wall, blocked = false, paint = 0, scene = emitterScene(), localRandom = meanRandom) {
  if (!WALL_LIGHTED[wall]) return null;
  let num = 0, num2 = 0, num3 = 0, flag = false;
  switch (wall) {
    case 357:
      if (!blocked)
      {
        num = 0.15;
        num2 = 0.27;
        num3 = 0.3;
        flag = true;
      }
      break;
    case 182:
      if (!blocked)
      {
        num = 0.24;
        num2 = 0.12;
        num3 = 0.089999996;
      }
      break;
    case 33:
      if (!blocked)
      {
        num = 0.089999996;
        num2 = 0.052500002;
        num3 = 0.24;
      }
      break;
    case 174:
      if (!blocked)
      {
        num = 0.2975;
      }
      break;
    case 175:
      if (!blocked)
      {
        if (paint == 0)
        {
          num = 0.075;
          num2 = 0.15;
          num3 = 0.4;
        }
        else
        {
          flag = true;
        }
      }
      break;
    case 176:
      if (!blocked)
      {
        num = 0.1;
        num2 = 0.1;
        num3 = 0.1;
      }
      break;
    case 137:
      if (!blocked)
      {
        var num4 = 0.4;
        num4 += (270 - scene.mouseTextColor) / 1500;
        num4 += localRandom.Next(0, 50) * 0.0005;
        num = 1 * num4;
        num2 = 0.5 * num4;
        num3 = 0.1 * num4;
      }
      break;
    case 44:
      if (!blocked)
      {
        num = scene.DiscoR / 255 * 0.15;
        num2 = scene.DiscoG / 255 * 0.15;
        num3 = scene.DiscoB / 255 * 0.15;
      }
      break;
    case 154:
      num = 0.6;
      num3 = 0.6;
      break;
    case 166:
      num = 0.6;
      num2 = 0.6;
      break;
    case 165:
      num3 = 0.6;
      break;
    case 156:
      num2 = 0.6;
      break;
    case 164:
      num = 0.6;
      break;
    case 155:
      num = 0.6;
      num2 = 0.6;
      num3 = 0.6;
      break;
    case 153:
      num = 0.6;
      num2 = 0.3;
      break;
    case 341:
      if (!blocked)
      {
        num = 0.25;
        num2 = 0.1;
        num3 = 0;
      }
      break;
    case 343:
      if (!blocked)
      {
        num = 0;
        num2 = 0.25;
        num3 = 0;
      }
      break;
    case 344:
      if (!blocked)
      {
        num = 0;
        num2 = 0.16;
        num3 = 0.34;
      }
      break;
    case 342:
      if (!blocked)
      {
        num = 0.3;
        num2 = 0;
        num3 = 0.17;
      }
      break;
    case 345:
      if (!blocked)
      {
        num = 0.3;
        num2 = 0;
        num3 = 0.35;
      }
      break;
    case 346:
      if (!blocked)
      {
        num = scene.DiscoR / 255 * 0.25;
        num2 = scene.DiscoG / 255 * 0.25;
        num3 = scene.DiscoB / 255 * 0.25;
      }
      break;
  }
  return flag && paint ? paintColor(paint).slice(0, 3).map(v => v / 765) : [num, num2, num3];
}

export function mixLiquidLight(kind, liquid, scene, lightColor) {
  if (liquid <= 0)
  {
    return;
  }
  if ((kind === 1))
  {
    var num = 0.55;
    num += (270 - scene.mouseTextColor) / 900;
    if (lightColor[0] < num)
    {
      lightColor[0] = num;
    }
    if (lightColor[1] < num)
    {
      lightColor[1] = num * 0.6;
    }
    if (lightColor[2] < num)
    {
      lightColor[2] = num * 0.2;
    }
  }
  else if ((kind === 3))
  {
    var num2 = 0.7;
    var num3 = 0.7;
    num2 += (270 - scene.mouseTextColor) / 900;
    num3 += (270 - scene.mouseTextColor) / 125;
    if (lightColor[0] < num2)
    {
      lightColor[0] = num2 * 0.6;
    }
    if (lightColor[1] < num3)
    {
      lightColor[1] = num3 * 0.25;
    }
    if (lightColor[2] < num2)
    {
      lightColor[2] = num2 * 0.9;
    }
  }
}

// TileLightScanner.cs:87–105 先墙，再方块，最后按源码阈值比较液体。
export function applyEmittedLight(world, frames, scene, x, y, i, kind, r, g, b, idx) {
  const tiles = world.tiles;
  const type = tiles.type[i], wall = tiles.wall[i], active = (tiles.flags[i] & F_ACTIVE) !== 0;
  const invisible = Boolean(tiles.coat?.[i] & COAT_INVISIBLE_BLOCK);
  const localRandom = randomAt(scene, x, y);
  const color = [r[idx], g[idx], b[idx]];
  const mix = (e) => {
    if (!e) return;
    for (let c = 0; c < 3; c++) color[c] = Math.max(color[c], e[c]);
  };
  if (WALL_LIGHTED[wall]) mix(wallEmission(wall, active && !!TILE_BLOCK_LIGHT[type] && (!invisible || !!scene.showEcho),
    tiles.waux?.[i] ?? 0, scene, localRandom));
  if (active && LIGHTED[type]) mix(tileEmission(type, frames?.x?.[i] ?? 0, frames?.y?.[i] ?? 0,
    tiles.aux?.[i] ?? 0, scene, x, y, world, invisible, color, localRandom));
  mixLiquidLight(kind, tiles.liquid[i], scene, color);
  r[idx] = color[0]; g[idx] = color[1]; b[idx] = color[2];
}
