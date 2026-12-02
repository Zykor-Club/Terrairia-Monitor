import { torchColor } from './light-sources.js';

// 来源行号随生成记录保存。坐标相位的单位是 60 Hz 游戏 tick。
// BEGIN GENERATED TILE ANIMATION
// 以下由 tools/gen-tile-anim.mjs 机械产生。源码：Main.cs、GameContent/Drawing/TileDrawing.cs。
export const TILE_ANIMATION_CLOCKS = {
  12: {"step":6,"count":10}, // Main:18783 / TileDrawing:5540
  17: {"step":6,"count":12}, // Main:18825 / TileDrawing:4966
  31: {"step":8,"count":4}, // Main:18843 / TileDrawing:5541
  77: {"step":6,"count":12}, // Main:18854 / TileDrawing:4971
  96: {"step":5,"count":4}, // Main:19014 / TileDrawing:5542
  106: {"step":5,"count":2}, // Main:18864 / TileDrawing:5389
  129: {"step":8,"count":6}, // Main:19366 / TileDrawing:4687
  133: {"step":4,"count":6}, // Main:18835 / TileDrawing:4739
  171: {"step":17,"count":4,"external":"独立的 XmasTree 灯饰图集"}, // Main:19024
  207: {"step":5,"count":6}, // Main:18874 / TileDrawing:6018
  215: {"step":4,"count":8}, // Main:18884 / TileDrawing:6144
  217: {"step":5,"count":5}, // Main:18904 / TileDrawing:5631
  218: {"step":5,"count":2}, // Main:18914 / TileDrawing:5632
  219: {"step":5,"count":10}, // Main:18924 / TileDrawing:5637
  220: {"step":5,"count":4}, // Main:18944 / TileDrawing:5638
  228: {"step":5,"count":3}, // Main:19318 / TileDrawing:5599
  231: {"step":17,"count":7}, // Main:18954 / TileDrawing:5600
  235: {"step":21,"count":4}, // Main:18964 / TileDrawing:5628
  238: {"step":21,"count":4}, // Main:18974 / TileDrawing:5548
  243: {"step":5,"count":6}, // Main:18984 / TileDrawing:5601
  244: {"step":5,"count":6}, // Main:18994 / TileDrawing:5606
  247: {"step":5,"count":8}, // Main:19004 / TileDrawing:5602
  270: {"step":9,"count":6}, // Main:19034 / TileDrawing:5643
  271: {"step":9,"count":6,"alias":270}, // Main:19045 / TileDrawing:5644
  272: {"step":10,"count":2}, // Main:19057 / TileDrawing:1137
  300: {"step":5,"count":7}, // Main:19067 / TileDrawing:5392
  301: {"step":5,"count":8}, // Main:19077 / TileDrawing:5393
  302: {"step":5,"count":4}, // Main:19087 / TileDrawing:5394
  303: {"step":5,"count":5}, // Main:19097 / TileDrawing:5395
  305: {"step":5,"count":12}, // Main:19107 / TileDrawing:5397
  306: {"step":5,"count":12}, // Main:19117 / TileDrawing:5398
  307: {"step":5,"count":2}, // Main:19127 / TileDrawing:5399
  308: {"step":5,"count":8}, // Main:19137 / TileDrawing:5400
  314: {"step":10,"count":5,"external":"矿车轨道的帧号与多层绘制"}, // Main:19147
  326: {"step":5,"count":8}, // Main:19157 / TileDrawing:6101
  327: {"step":10,"count":8}, // Main:19167 / TileDrawing:6102
  328: {"step":5,"count":8}, // Main:19227 / TileDrawing:6103
  329: {"step":5,"count":8}, // Main:19237 / TileDrawing:6104
  336: {"step":5,"count":4}, // Main:19217 / TileDrawing:6125
  340: {"step":5,"count":4}, // Main:19256 / TileDrawing:6126
  341: {"step":5,"count":4}, // Main:19256 / TileDrawing:6127
  342: {"step":5,"count":4}, // Main:19256 / TileDrawing:6128
  343: {"step":5,"count":4}, // Main:19256 / TileDrawing:6129
  344: {"step":5,"count":4}, // Main:19256 / TileDrawing:6130
  345: {"step":10,"count":8}, // Main:19177 / TileDrawing:6105
  351: {"step":5,"count":3}, // Main:19269 / TileDrawing:6106
  354: {"step":5,"count":8}, // Main:19279 / TileDrawing:5401
  355: {"step":5,"count":8,"alias":354}, // Main:19289 / TileDrawing:5402
  377: {"step":5,"count":4}, // Main:19290 / TileDrawing:5407
  379: {"step":10,"count":4}, // Main:19300 / TileDrawing:5420
  390: {"step":8,"count":7}, // Main:19310 / TileDrawing:5449
  405: {"step":5,"count":8}, // Main:19326 / TileDrawing:5525
  406: {"step":8,"count":6}, // Main:19334 / TileDrawing:5459
  410: {"step":8,"count":8}, // Main:19392 / TileDrawing:6040
  412: {"step":1,"count":240,"external":"远古操纵机的独立混色光晕"}, // Main:19379 / TileDrawing:5452
  421: {"step":4,"count":4}, // Main:19456 / TileDrawing:6107
  422: {"step":4,"count":4,"reverse":true}, // Main:19464 / TileDrawing:6108
  452: {"step":5,"count":15}, // Main:19342 / TileDrawing:5479
  455: {"step":5,"count":6,"external":"需要原版派对场景状态"}, // Main:19350 / TileDrawing:5489
  456: {"step":1,"count":240,"external":"主体另用随机推进的计数器"}, // Main:19388 / TileDrawing:5514
  458: {"step":10,"count":8}, // Main:19187 / TileDrawing:6109
  459: {"step":10,"count":8}, // Main:19197 / TileDrawing:6110
  463: {"step":10,"count":6}, // Main:19472 / TileDrawing:5411
  464: {"step":5,"count":23}, // Main:19480 / TileDrawing:5412
  480: {"step":8,"count":8}, // Main:19400 / TileDrawing:6055
  485: {"step":5,"count":4}, // Main:19488 / TileDrawing:4785
  499: {"step":5,"count":8}, // Main:19358 / TileDrawing:5403
  507: {"step":20,"count":8}, // Main:19248 / TileDrawing:6117
  508: {"step":20,"count":8}, // Main:19252 / TileDrawing:6118
  509: {"step":8,"count":8}, // Main:19408 / TileDrawing:6056
  564: {"step":5,"count":36}, // Main:19496 / TileDrawing:5633
  565: {"step":4,"count":5}, // Main:19532 / TileDrawing:5617
  572: {"step":6,"count":4}, // Main:19541 / TileDrawing:5699
  581: {"step":9,"count":6,"alias":270}, // Main:19046 / TileDrawing:5645
  592: {"step":5,"count":8}, // Main:18894 / TileDrawing:5596
  593: {"step":5,"count":9,"reset":5}, // Main:19505 / TileDrawing:5552
  594: {"step":5,"count":9,"reset":5}, // Main:19514 / TileDrawing:5573
  614: {"step":5,"count":6}, // Main:19523 / TileDrawing:5372
  639: {"step":6,"count":10}, // Main:18795 / TileDrawing:5543
  642: {"step":5,"count":6}, // Main:18934 / TileDrawing:5639
  657: {"step":8,"count":8}, // Main:19416 / TileDrawing:6057
  658: {"step":4,"count":10}, // Main:19424 / TileDrawing:6072
  660: {"step":9,"count":5}, // Main:19047 / TileDrawing:5672
  665: {"step":6,"count":10,"alias":12}, // Main:18794 / TileDrawing:5544
  696: {"step":8,"count":4,"alias":31}, // Main:18853 / TileDrawing:5545
  708: {"step":10,"count":8}, // Main:19207 / TileDrawing:6111
  720: {"step":8,"count":16}, // Main:19432 / TileDrawing:6058
  721: {"step":8,"count":32}, // Main:19440 / TileDrawing:6059
  725: {"step":8,"count":4}, // Main:19448 / TileDrawing:6060
  739: {"step":11,"count":4}, // Main:18805 / TileDrawing:4595
  748: {"step":8,"count":8}, // Main:18815 / TileDrawing:4596
};

export const TORCH_DUST_IDS = [6,59,60,61,62,63,64,65,75,135,158,169,156,234,66,242,293,294,295,296,297,298,307,310]; // ID/TorchID.cs:75–80

export function frameOffset(type, x, y, fx = 0, fy = 0) {
  const step = TILE_ANIMATION_CLOCKS[type]?.step ?? 0;
  switch (type) {
    case 272: return (x % 2 + y % 2 + x % 3 + y % 3) * step;
    case 270: return (x % 6 + (x % 2 === 0 ? 3 : 0) + (x % 3 === 0 ? 3 : 0) + (x % 4 === 0 ? 3 : 0)) * step;
    case 271: return (x % 6 + (x % 2 === 0 ? 3 : 0) + (x % 3 === 0 ? 3 : 0) + (x % 4 === 0 ? 3 : 0)) * step;
    case 581: return (x % 6 + (x % 2 === 0 ? 3 : 0) + (x % 3 === 0 ? 3 : 0) + (x % 4 === 0 ? 3 : 0)) * step;
    case 660: return (x % 5 + (x % 2 === 0 ? 3 : 0) + (x % 3 === 0 ? 3 : 0) + (x % 4 === 0 ? 3 : 0)) * step;
    case 572: return x % 4 * step;
    case 207: return (x - (fx % 36 !== 0 ? 1 : 0)) % 6 * step;
    case 485: return (x - Math.trunc(fx / 18) + y - Math.trunc(fy / 18)) * step;
    case 507: return x * 11 + y * 27;
    case 508: return x * 11 + y * 27;
    default: return 0;
  }
}

function frameGeometry(type, fx, fy, x, frame) {
  let addFrX = 0, addFrY = frame * 38, top = 0, height = 16, flip = false;
  switch (type) {
    case 12:
    case 31:
    case 96:
    case 390:
    case 639:
    case 665:
    case 696:
    {
      addFrY = frame * 36;
      break;
    }
    case 17:
    case 77:
    {
      height = 18;
      break;
    }
    case 106:
    case 592:
    {
      addFrY = frame * 54;
      break;
    }
    case 129:
    {
      addFrY = 0;
      if (fx >= 324)
      {
        let num55 = Math.trunc((fx - 324) / 18);
        let num56 = (num55 + frame) % 6 - num55;
        addFrX = num56 * 18;
      }
      break;
    }
    case 133:
    {
      top = 2;
      break;
    }
    case 207:
    {
      top = 2;
      if (fy >= 72)
      {
        addFrY = frame;
        addFrY *= 72;
      }
      else
      {
        addFrY = 0;
      }
      break;
    }
    case 215:
    {
      if (fy < 36)
      {
        addFrY = frame * 36;
      }
      else
      {
        addFrY = 252;
      }
      top = 2;
      break;
    }
    case 217:
    case 218:
    case 564:
    {
      addFrY = frame * 36;
      top = 2;
      break;
    }
    case 219:
    case 220:
    case 300:
    case 301:
    case 302:
    case 303:
    case 305:
    case 306:
    case 307:
    case 308:
    case 354:
    case 355:
    case 499:
    case 642:
    {
      addFrY = frame * 54;
      top = 2;
      break;
    }
    case 228:
    case 231:
    case 243:
    case 247:
    {
      top = 2;
      addFrY = frame * 54;
      break;
    }
    case 235:
    {
      addFrY = frame * 18;
      break;
    }
    case 238:
    {
      top = 2;
      addFrY = frame * 36;
      break;
    }
    case 244:
    {
      top = 2;
      if (fx < 54)
      {
        addFrY = frame * 36;
      }
      else
      {
        addFrY = 0;
      }
      break;
    }
    case 270:
    case 271:
    case 581:
    {
      {
        let num22 = frame;
        addFrX = num22 * 18;
        addFrY = 0;
        if (x % 2 === 0)
        {
          flip = true;
        }
        break;
      }
    }
    case 272:
    case 507:
    case 508:
    {
      addFrY = frame * 90;
      break;
    }
    case 326:
    case 327:
    case 328:
    case 329:
    case 345:
    case 351:
    case 379:
    case 421:
    case 422:
    case 458:
    case 459:
    case 708:
    {
      addFrY = frame * 90;
      break;
    }
    case 336:
    case 340:
    case 341:
    case 342:
    case 343:
    case 344:
    {
      addFrY = frame * 90;
      top = 2;
      break;
    }
    case 377:
    {
      addFrY = frame * 38;
      top = 2;
      break;
    }
    case 405:
    {
      {
        height = 16;
        if (fy > 0)
        {
          height = 18;
        }
        let num36 = frame;
        if (fx >= 54)
        {
          num36 = 0;
        }
        addFrY = num36 * 38;
        break;
      }
    }
    case 406:
    {
      {
        height = 16;
        if (fy % 54 >= 36)
        {
          height = 18;
        }
        let num54 = frame;
        if (fy >= 108)
        {
          num54 = 6 - Math.trunc(fy / 54);
        }
        else if (fy >= 54)
        {
          num54 = frame - 1;
        }
        addFrY = num54 * 56;
        addFrY += Math.trunc(fy / 54) * 2;
        break;
      }
    }
    case 410:
    {
      if (fy === 36)
      {
        height = 18;
      }
      if (fy >= 56)
      {
        addFrY = frame;
        addFrY *= 56;
      }
      else
      {
        addFrY = 0;
      }
      break;
    }
    case 452:
    {
      {
        let num49 = frame;
        if (fx >= 54)
        {
          num49 = 0;
        }
        addFrY = num49 * 54;
        break;
      }
    }
    case 463:
    case 464:
    {
      addFrY = frame * 72;
      top = 2;
      break;
    }
    case 480:
    case 509:
    case 657:
    case 720:
    case 721:
    case 725:
    {
      top = 2;
      if (fy >= 54)
      {
        addFrY = frame;
        addFrY *= 54;
      }
      else
      {
        addFrY = 0;
      }
      break;
    }
    case 485:
    {
      {
        top = 2;
        let num14 = frame;
        addFrY = num14 * 36;
        break;
      }
    }
    case 565:
    {
      top = 2;
      if (fx < 36)
      {
        addFrY = frame * 36;
      }
      else
      {
        addFrY = 0;
      }
      break;
    }
    case 572:
    {
      {
        let num17 = frame;
        addFrX = num17 * 18;
        addFrY = 0;
        if (x % 2 === 0)
        {
          flip = true;
        }
        break;
      }
    }
    case 593:
    {
      {
        if (fx >= 18)
        {
          addFrX = -18;
        }
        top = 2;
        if (fx < 18)
        {
          addFrY = frame * 18;
        }
        else
        {
          addFrY = 0;
        }
        break;
      }
    }
    case 594:
    {
      {
        if (fx >= 36)
        {
          addFrX = -36;
        }
        top = 2;
        if (fx < 36)
        {
          addFrY = frame * 36;
        }
        else
        {
          addFrY = 0;
        }
        break;
      }
    }
    case 614:
    {
      addFrX = frame * 54;
      addFrY = 0;
      top = 2;
      break;
    }
    case 658:
    {
      top = 2;
      switch (Math.trunc(fy / 54))
      {
      default:
        addFrY = frame;
        addFrY *= 54;
        break;
      case 1:
        addFrY = frame;
        addFrY *= 54;
        addFrY += 486;
        break;
      case 2:
        addFrY = frame;
        addFrY *= 54;
        addFrY += 972;
        break;
      }
      break;
    }
    case 660:
    {
      {
        let num18 = frame;
        addFrX = num18 * 18;
        addFrY = 0;
        if (x % 2 === 0)
        {
          flip = true;
        }
        break;
      }
    }
    case 739:
    case 748:
    {
      {
        let num19 = frame;
        addFrY = num19 * 90;
        break;
      }
    }
  }
  return [fx + addFrX, fy + addFrY, top, height, flip];
}
// END GENERATED TILE ANIMATION

export const hasTileAnimation = type => Object.hasOwn(TILE_ANIMATION_CLOCKS, type) && !TILE_ANIMATION_CLOCKS[type].external;
export const tileAnimationTick = now => Math.floor(now * 60 / 1000);
export function tileAnimationFrame(type, tick) {
  const clock = TILE_ANIMATION_CLOCKS[type];
  if (!clock) return 0;
  const { step, count, reset = 0, reverse = false } = clock;
  const advances = Math.floor(Math.max(0, tick) / step);
  if (reverse) return (count - advances % count) % count;
  return advances < count ? advances : reset + (advances - count) % (count - reset);
}

export function tileCanAnimate(type, fx, fy, x = 0) {
  if (!hasTileAnimation(type)) return false;
  const first = frameGeometry(type, fx, fy, x, 0);
  const next = frameGeometry(type, fx, fy, x, 1);
  return first[0] !== next[0] || first[1] !== next[1];
}

export function tileAnimationSource(type, fx, fy, x = 0, y = 0) {
  const [sx, sy, top, height, flip] = frameGeometry(type, fx, fy, x, 0);
  const next = frameGeometry(type, fx, fy, x, 1);
  const frames = [sx, sy];
  if (sx !== next[0] || sy !== next[1]) {
    frames.push(next[0], next[1]);
    for (let frame = 2; frame < TILE_ANIMATION_CLOCKS[type].count; frame++) {
      const [xx, yy] = frameGeometry(type, fx, fy, x, frame);
      frames.push(xx, yy);
    }
  }
  return { sx, sy, top, height, flip, frames, count: frames.length / 2, offset: frameOffset(type, x, y, fx, fy) };
}

export function tileAnimationFits(spec, img) {
  for (let i = 0; i < spec.frames.length; i += 2) {
    const sx = spec.frames[i], sy = spec.frames[i + 1];
    if (sx < 0 || sx + 16 > img.width || sy < 0 || sy + spec.height > img.height) return false;
  }
  return true;
}

export function createTileAnimationCache() {
  const tiles = new Map();
  return (tile, rgb, paintFrame) => {
    const { type, img, spec, paint, dim } = tile;
    const key = [type, spec.frames.join(','), spec.height, spec.flip, paint, dim, ...rgb].join('/');
    const cached = tiles.get(key);
    if (cached) {
      tiles.delete(key);
      tiles.set(key, cached);
      return cached;
    }
    const atlas = document.createElement('canvas');
    atlas.width = 16 * spec.count;
    atlas.height = spec.height;
    const g = atlas.getContext('2d');
    g.globalAlpha = dim;
    if (spec.flip) {
      g.translate(atlas.width, 0);
      g.scale(-1, 1);
    }
    for (let f = 0; f < spec.count; f++) {
      const sx = spec.frames[2 * f], sy = spec.frames[2 * f + 1];
      const dx = 16 * (spec.flip ? spec.count - 1 - f : f);
      if (paint) g.drawImage(paintFrame(img, sx, sy, 16, spec.height, paint), dx, 0);
      else g.drawImage(img, sx, sy, 16, spec.height, dx, 0, 16, spec.height);
    }
    if (rgb.some(v => v !== 255)) {
      const px = g.getImageData(0, 0, atlas.width, atlas.height);
      for (let i = 0; i < px.data.length; i += 4) for (let c = 0; c < 3; c++) px.data[i + c] *= rgb[c] / 255;
      g.putImageData(px, 0, 0);
    }
    tiles.set(key, atlas);
    if (tiles.size > 384) tiles.delete(tiles.keys().next().value);
    return atlas;
  };
}

export const DUST_LIMIT = 24;
export const DUST_REACH = 4;
export const WATERFALL_DUST_WINDOW = 64;
export const WATERFALL_DUST_LIMIT = 8;
const WATERFALL_DUST_LIFE = 32;
const WATERFALL_DUST_STYLE = -2;

// Dust.cs:176–190。横排 100 个 ID，各有 3 张 8×8 小图，贴图之间留 2px。
export function dustFrame(id, variant) {
  return [id % 100 * 10, (Math.floor(id / 100) * 3 + variant) * 10, 8, 8];
}

function dustHash(v) {
  v = Math.imul(v ^ (v >>> 16), 0x7feb352d);
  v = Math.imul(v ^ (v >>> 15), 0x846ca68b);
  return (v ^ (v >>> 16)) >>> 0;
}

export function tileDustEmitter(type, fx, fy, x, y) {
  const seed = dustHash((x << 16) | y);
  // TileDrawing.cs:7239–7260。贴墙方向改变火星的发射点。
  if (type === 4 && fx >= 0 && fx < 66 && fy >= 0) {
    const style = Math.min(TORCH_DUST_IDS.length - 1, Math.trunc(fy / 22));
    return { kind: type, x, y, seed, style, id: TORCH_DUST_IDS[style], dx: fx === 22 ? 10 : fx === 44 ? 6 : 8 };
  }
  // TileDrawing.cs:6912–6926。只从点燃篝火的顶行出烟。
  if (type === 215 && fy === 0) {
    return { kind: type, x, y, seed, style: -1, id: 31, dx: 6, edge: fx === 0 ? 1 : fx === 36 ? -1 : 0 };
  }
  // Main.cs:7806 / TileDrawing.cs:7556–7575,7655–7672。合并为每颗水晶一个亮度相关的红闪源。
  if (type === 12 && fx === 0 && fy === 0) return { kind: type, x, y, seed, style: -1, id: 43, dx: 0, shine: 255 };
  return null;
}

// 将每次发射作为确定性短事件。消费时直接按年龄算位置，跳转机位也不积累历史队列。
function dustAge(seed, tick, period, life) {
  const local = tick + (seed >>> 0) % period;
  const random = dustHash(seed ^ Math.imul(Math.floor(local / period), 0x9e3779b1));
  return [local % period - (random >>> 24) % (period - life + 1), random];
}

export function sampleTileDust(source, tick, emit) {
  const { kind, seed, id, dx, style } = source;
  if (kind === 12) {
    const brightness = Math.floor(source.shine / 30);
    if (!brightness) return;
    // 原版该闪点无初速。四格合并一次取样，亮度决定事件间隔。
    const [age, bits] = dustAge(seed, tick, Math.ceil(75 / brightness) + 10, 10);
    if (age >= 0 && age < 10) {
      const opacity = Math.min(1, (age + 1) / 4, (10 - age) / 4) * source.shine / 255;
      emit(id, bits % 3, style, 4 + (bits >>> 4) % 24, 4 + (bits >>> 9) % 24, 3 + 3 * opacity, opacity);
    }
    return;
  }
  if (kind === 215) {
    // 尘 31 的上升速度沿用原版 0.5–1.4 px/tick，衰减轨迹有界。
    const [age, bits] = dustAge(seed, tick, 34, 31);
    if (age >= 0 && age < 31) {
      const spread = source.edge * (bits & 7);
      const v = 0.5 + ((bits >>> 8) % 10) * 0.1;
      emit(id, bits % 3, style, dx + spread + (((bits >>> 4) & 7) - 3) * age * 0.05,
        1 - v * age / (1 + age * 0.01), 4 + age * 0.16, Math.min(1, (age + 1) / 4) * (1 - age / 31) * 0.45);
    }
  }
  // 篝火火星取火把尘 6 做地图近似，火把款式直接使用 TorchID.Dust。
  const [age, bits] = dustAge(seed ^ 0xc13fa9a9, tick, kind === 4 ? 40 : 29, 18);
  if (age >= 0 && age < 18) {
    const grav = bits % 3 === 0 ? 0.018 : 0;
    emit(kind === 4 ? id : 6, bits % 3, style, dx + (bits & 3) - 2 + (((bits >>> 5) & 7) - 3) * age * 0.1,
      4 - 1.5 * age + grav * age * age, 2 + (bits & 1), (1 - age / 18) * 0.85);
  }
}

// WaterfallManager.cs:679–681、1048–1066。按坐标和游戏 tick 复现 Next(20000) 的概率。
export function waterfallDustEvents(pieces, firstTick, lastTick) {
  const events = [], taken = new Set();
  for (const p of pieces) {
    if (p.rain || !(p.step > 50)) continue;
    const cell = (p.x << 16) | p.y;
    if (taken.has(cell)) continue;
    taken.add(cell);
    const seed = dustHash(cell ^ 0x4ce10f75);
    for (let tick = Math.max(0, firstTick); tick <= lastTick; tick++) {
      const bits = dustHash(seed ^ Math.imul(tick, 0x9e3779b1));
      const roll = bits % 20000;
      if (roll < 9) events.push({ x: p.x, y: p.y, tick, roll, bits, direction: p.direction });
    }
  }
  return events;
}

export function sampleWaterfallDust(event, tick, brightness, emit) {
  const age = tick - event.tick;
  if (age < 0 || age >= WATERFALL_DUST_LIFE || brightness <= 20 || event.roll >= brightness / 30) return;
  const bits = event.bits >>> 15;
  // Dust.NewDust：10×8 发射矩形内留 4px，速度归零，初始 scale=0.5，随机 ±20%。
  const dx = 4 + bits % 6 - event.direction * 7;
  const dy = 10 + (bits >>> 3) % 4;
  const scale = 0.4 + ((bits >>> 6) % 21) / 100;
  const fade = Math.min(1, (WATERFALL_DUST_LIFE - age) / 12);
  emit(43, (bits >>> 11) % 3, WATERFALL_DUST_STYLE, dx, dy, 8 * scale, fade * (0.9 + brightness / 2550));
}

export function createTileDustStamps(atlas) {
  const stamps = new Map();
  return (id, variant, style) => {
    const key = id * 6 + variant + (style === WATERFALL_DUST_STYLE ? 3 : 0); // 红色水晶与白色瀑布各用一份图章。
    if (stamps.has(key)) return stamps.get(key);
    const stamp = document.createElement('canvas');
    stamp.width = 8; stamp.height = 8;
    const g = stamp.getContext('2d');
    if (atlas) {
      const [sx, sy, sw, sh] = dustFrame(id, variant);
      g.drawImage(atlas, sx, sy, sw, sh, 0, 0, 8, 8);
      if (id === 43 && style !== WATERFALL_DUST_STYLE) {
        g.globalCompositeOperation = 'source-in';
        g.fillStyle = '#ff3d56';
        g.fillRect(0, 0, 8, 8);
      }
    } else if (id === 31) {
      // 没有本机图集时用原创的三种像素剪影。
      g.fillStyle = '#6c6870';
      g.fillRect(1 + variant, 1, 4, 3);
      g.fillStyle = '#a3a1a1';
      g.fillRect(1, 3, 5, 3);
      g.fillRect(3, 5, 3, 2);
    } else {
      const color = style >= 0 ? torchColor(style) : [1, 0.68, 0.3];
      const white = style === WATERFALL_DUST_STYLE;
      const [r, g0, b] = white ? [228, 242, 255] : id === 43 ? [255, 42, 75]
        : color.map(c => Math.round(Math.min(1, 0.24 + c * 0.76) * 255));
      g.fillStyle = 'rgb(' + r + ',' + g0 + ',' + b + ')';
      g.fillRect(1 + variant, 3, 6 - variant, 2);
      g.fillRect(3, 1 + variant, 2, 6 - variant);
      g.fillStyle = white ? '#fff' : id === 43 ? '#ffbac3' : '#fff1ce';
      g.fillRect(3, 3, 2, 2);
    }
    stamps.set(key, stamp);
    return stamp;
  };
}

// TileDrawing.cs:706–710、8825–8873 / Main.cs:19549–19552。
export function pylonStyle(fx, fy) {
  return fy === 0 && fx >= 0 && fx % 54 === 0 && fx < 11 * 54 ? fx / 54 : -1;
}

export function pylonCrystalFrame(width, height, style, x, y, now, animate) {
  const sw = Math.floor(width / 14), sh = Math.floor(height / 8);
  const tick = animate ? tileAnimationTick(now) : 0;
  const row = Math.floor(((tick + x + y) % 64) / 8);
  const seconds = animate ? now / 1000 : 0;
  const drift = Math.sin(seconds * 2 * Math.PI / 5);
  return { sx: (3 + style) * sw, sy: row * sh, sw, sh,
    x: 24, y: 24 + 4 * drift, radius: 6 + 2 * drift,
    glow: 0.1 * (0.8 + 0.2 * Math.sin(seconds * 2 * Math.PI)) };
}

export function createPylonCrystalCache() {
  const cache = new Map();
  return (img, style, lightRgb) => {
    const rgb = lightRgb.map(value => Math.round(204 + value * 0.2));
    if (rgb.every(value => value === 255)) return null;
    const key = style + ':' + rgb.join('/');
    const existing = cache.get(key);
    if (existing) return existing;
    const { sx, sw, sh } = pylonCrystalFrame(img.width, img.height, style, 0, 0, 0, false);
    if (!sw || !sh) return null;
    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh * 8;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, sx, 0, sw, canvas.height, 0, 0, sw, canvas.height);
    const data = ctx.getImageData(0, 0, sw, canvas.height);
    for (let i = 0; i < data.data.length; i += 4) {
      for (let c = 0; c < 3; c++) data.data[i + c] *= rgb[c] / 255;
    }
    ctx.putImageData(data, 0, 0);
    cache.set(key, canvas);
    if (cache.size > 128) cache.delete(cache.keys().next().value);
    return canvas;
  };
}

// TileID.cs:263、273。最小版仅接单格草花与正向藤，保留原有家具、香蒲和反向藤路径。
const WIND_GRASS = new Set([3, 20, 24, 61, 71, 73, 74, 83, 84, 110, 113, 201]);
const WIND_VINES = new Set([382, 62, 115, 205, 52, 528, 636, 638]);
const WIND_WALLS = new Set([0, 150, 138, 145, 107, 152, 140, 139, 141, 106, 245, 315, 317]);
export const WIND_VINE_DEPTH = 4;

// WorldGen.cs:87578–87612 / WallID.cs:54。离线世界只有地表和遮挡，统一使用普通世界高度规则。
export function tileWindKind(type, y, surface, wall, liquid) {
  if (!(surface > 0 && y < surface) || !WIND_WALLS.has(wall)) return 0;
  if (WIND_VINES.has(type)) return 2;
  return !liquid && WIND_GRASS.has(type) ? 1 : 0;
}

export function isWindVine(type) {
  return WIND_VINES.has(type);
}

// TileDrawing.cs:7827–7853、8540–8559、9225–9318。用可重现的风相代替现场风场。
export function tileWindOffsets(kind, x, y, depth, anchoredBelow, tick) {
  const t = Math.floor(tick / 2) / 30;
  const phase = dustHash(Math.imul(x, 73856093) ^ Math.imul(kind === 1 ? y : 0, 19349663)) / 2 ** 32 * 2 * Math.PI;
  const wind = 0.75 * Math.sin(2.3 * t + 0.11 * x) + 0.25 * Math.sin(3.1 * t + phase);
  if (kind === 1) return [1.6 * wind, 0];
  const displacement = (d, row) => Math.min(d, WIND_VINE_DEPTH) * 0.58
    * (0.75 * Math.sin(2.3 * t + 0.11 * x + row * 0.09) + 0.25 * Math.sin(3.1 * t + phase + row * 0.13));
  return [displacement(depth, y), anchoredBelow ? 0 : displacement(depth + 1, y + 1)];
}

// TileDrawing.cs:2729–2745、6144–6155。Flames[15] 与点燃的篝火本体用同一帧。
export function campfireGlowFrame(fx, fy, tick) {
  if (fx < 0 || fx >= 16 * 54 || (fy !== 0 && fy !== 18)) return null;
  return { sx: fx, sy: fy + 36 * tileAnimationFrame(215, tick), style: Math.floor(fx / 54) };
}

export function campfireGlowTint(style, phase) {
  if (style === 14) return [50, 50, 100, 20];
  if (style === 15) return [255, 255, 255, 200];
  if (style !== 5) return [255, 255, 255, 0];
  // 与 torchDiscoPhase 相同的 12 桶，依次提升或衰减一个颜色通道。
  const ramp = [0, 128, 255, 255, 255, 255, 255, 128, 0, 0, 0, 0];
  return [ramp[(phase + 4) % 12], ramp[phase], ramp[(phase + 8) % 12], 0];
}

export function createCampfireGlowCache() {
  const cache = new Map();
  return (img, fx, fy) => {
    const base = campfireGlowFrame(fx, fy, 0);
    if (!base || fx + 16 > img.width || fy + 36 * 7 + 16 > img.height) return null;
    const { style } = base;
    if (style !== 5 && style !== 14 && style !== 15) return { image: img, fx, fy, step: 36 };
    const key = fx + ':' + fy;
    if (cache.has(key)) return cache.get(key);
    const phases = style === 5 ? 12 : 1;
    const makeCanvas = () => {
      const c = document.createElement('canvas');
      c.width = phases * 16;
      c.height = 8 * 16;
      return c;
    };
    const image = makeCanvas(), mask = phases === 1 ? makeCanvas() : null;
    const g = image.getContext('2d', { willReadFrequently: true });
    const m = mask?.getContext('2d');
    for (let row = 0; row < 8; row++) {
      g.drawImage(img, fx, fy + row * 36, 16, 16, 0, row * 16, 16, 16);
      const raw = g.getImageData(0, row * 16, 16, 16);
      const pixels = g.createImageData(16, 16);
      const black = m?.createImageData(16, 16);
      for (let phase = 0; phase < phases; phase++) {
        const tint = campfireGlowTint(style, phase);
        for (let i = 0; i < pixels.data.length; i += 4) {
          for (let c = 0; c < 3; c++) pixels.data[i + c] = raw.data[i + c] * tint[c] / 255;
          pixels.data[i + 3] = raw.data[i + 3];
          if (black) black.data[i + 3] = raw.data[i + 3] * tint[3] / 255;
        }
        g.putImageData(pixels, phase * 16, row * 16);
      }
      if (black) m.putImageData(black, 0, row * 16);
    }
    const sprite = { image, mask, fx: 0, fy: 0, step: 16, disco: phases > 1 };
    cache.set(key, sprite);
    return sprite;
  };
}
