// 自动生成，勿手改。运行 node MapViewer/tools/gen-map-options.mjs。
// 源文件：_analysis/decompiled/terraria1461n/Terraria/Map/MapHelper.cs
// GetTileType: 1926–1986，GetWallType: 1988–2026，GetTileBaseOption: 2085–3029
// 提取日期（UTC）：2026-11-29

const tileOptionCounts = Object.freeze({"4":2,"5":2,"15":2,"19":2,"21":5,"26":2,"27":2,"28":9,"31":2,"80":4,"82":7,"83":7,"84":7,"89":3,"105":3,"129":2,"133":2,"134":2,"137":3,"149":3,"160":9,"165":4,"178":7,"184":11,"185":12,"186":12,"187":12,"227":12,"240":5,"242":2,"419":3,"420":6,"423":7,"428":0,"440":7,"441":5,"453":3,"457":5,"461":4,"467":13,"468":13,"493":6,"518":3,"519":6,"529":5,"530":4,"548":2,"560":3,"572":6,"591":9,"597":11,"627":9,"628":9,"647":12,"648":12,"649":12,"650":12,"653":9,"692":9,"693":4,"694":4,"695":2,"696":2});
const wallOptionCounts = Object.freeze({"21":0,"27":2,"88":0,"89":0,"90":0,"91":0,"92":0,"93":0,"168":0,"241":0});
const treeTrunks = Object.freeze([5,72,583,584,585,586,587,588,589,596,616,634]);
const corruptTiles = Object.freeze([23,661,25,112,163,398,400,636]);
const crimsonTiles = Object.freeze([199,662,203,234,200,399,401,205]);
const hallowTiles = Object.freeze([109,492,117,116,164,402,403,115]);
const solidTiles = Object.freeze({"0":1,"1":1,"2":1,"6":1,"7":1,"8":1,"9":1,"10":1,"19":1,"22":1,"23":1,"25":1,"30":1,"37":1,"38":1,"39":1,"40":1,"41":1,"43":1,"44":1,"45":1,"46":1,"47":1,"48":1,"53":1,"54":1,"56":1,"57":1,"58":1,"59":1,"60":1,"63":1,"64":1,"65":1,"66":1,"67":1,"68":1,"70":1,"75":1,"76":1,"107":1,"108":1,"109":1,"111":1,"112":1,"116":1,"117":1,"118":1,"119":1,"120":1,"121":1,"122":1,"123":1,"127":1,"130":1,"137":1,"138":1,"140":1,"145":1,"146":1,"147":1,"148":1,"150":1,"151":1,"152":1,"153":1,"154":1,"155":1,"156":1,"157":1,"158":1,"159":1,"160":1,"161":1,"162":1,"163":1,"164":1,"166":1,"167":1,"168":1,"169":1,"170":1,"175":1,"176":1,"177":1,"179":1,"180":1,"181":1,"182":1,"183":1,"188":1,"189":1,"190":1,"191":1,"192":1,"193":1,"194":1,"195":1,"196":1,"197":1,"198":1,"199":1,"200":1,"202":1,"203":1,"204":1,"206":1,"208":1,"211":1,"221":1,"222":1,"223":1,"224":1,"225":1,"226":1,"229":1,"230":1,"232":1,"234":1,"235":1,"239":1,"248":1,"249":1,"250":1,"251":1,"252":1,"253":1,"272":1,"273":1,"274":1,"284":1,"311":1,"312":1,"313":1,"315":1,"321":1,"322":1,"325":1,"326":1,"327":1,"328":1,"329":1,"345":1,"346":1,"347":1,"348":1,"350":1,"357":1,"367":1,"368":1,"369":1,"370":1,"371":1,"379":1,"380":1,"381":1,"383":1,"384":1,"385":1,"387":1,"388":1,"396":1,"397":1,"398":1,"399":1,"400":1,"401":1,"402":1,"403":1,"404":1,"407":1,"408":1,"409":1,"415":1,"416":1,"417":1,"418":1,"421":1,"422":1,"426":1,"427":1,"430":1,"431":1,"432":1,"433":1,"434":1,"446":1,"447":1,"448":1,"458":1,"459":1,"460":1,"472":1,"473":1,"474":1,"476":1,"477":1,"478":1,"479":1,"481":1,"482":1,"483":1,"484":1,"492":1,"495":1,"496":1,"498":1,"500":1,"501":1,"502":1,"503":1,"507":1,"508":1,"512":1,"513":1,"514":1,"515":1,"516":1,"517":1,"534":1,"535":1,"536":1,"537":1,"539":1,"540":1,"541":1,"546":1,"557":1,"562":1,"563":1,"566":1,"618":1,"625":1,"626":1,"627":1,"628":1,"633":1,"635":1,"641":1,"659":1,"661":1,"662":1,"664":1,"666":1,"667":1,"668":1,"669":1,"670":1,"671":1,"672":1,"673":1,"674":1,"675":1,"676":1,"677":1,"678":1,"679":1,"680":1,"681":1,"682":1,"683":1,"684":1,"685":1,"686":1,"687":1,"688":1,"689":1,"690":1,"691":1,"692":1,"708":1,"711":1,"712":1,"713":1,"714":1,"715":1,"716":1,"717":1,"718":1,"719":1,"722":1,"726":1,"734":1,"735":1,"736":1,"737":1,"738":1,"739":1,"740":1,"741":1,"742":1,"743":1,"744":1,"745":1,"746":1,"747":1,"748":1,"749":1,"750":1});
const beachDistance = 380;
const mushroomGround = 70;

function idiv(value, divisor) {
  return Math.trunc(value / divisor);
}

function tileIndex(world, x, y, padding = 0) {
  if (!world?.tiles || x < padding || y < padding
    || x >= world.w - padding || y >= world.h - padding) return -1;
  return x * world.h + y;
}

// WorldGen.GetTreeBottom / GetTreeTypeAndTreeBottom (WorldGen.cs:63870 / :63487).
function isMushroomTree(world, x, y, frameX, frameY) {
  if (!world?.tiles) return false;
  const column = idiv(frameX, 22);
  const row = idiv(frameY, 22);
  if ((column === 3 && row <= 2) || (column === 2 && row >= 6)) x++;
  else if ((column === 4 && row >= 3 && row <= 5) || (column === 1 && row >= 6 && row <= 8)
    || (column === 3 && row >= 9)) x--;

  let index = tileIndex(world, x, y);
  if (index < 0) return false;
  const { type, flags } = world.tiles;
  while (y < world.h - 1 && (!(flags[index] & 1) || treeTrunks.includes(type[index]))) {
    y++;
    index++;
  }
  return Boolean((flags[index] & 1) && type[index] === mushroomGround);
}

// WorldGen.GetCactusType (WorldGen.cs:47972). tileSolid 来自同版本的 vanilla-sets.js。
function getCactusType(world, x, y, frameX, frameY) {
  if (frameX === 36 || (frameX === 108 && frameY === 18)) x--;
  if (frameX === 54 || (frameX === 108 && frameY !== 18)) x++;
  let index = tileIndex(world, x, y, 2);
  if (index < 0) return [false, false, false];

  const { type, flags } = world.tiles;
  const lastY = y + 20;
  let foundCactus = Boolean((flags[index] & 1) && type[index] === 80);
  while (!(flags[index] & 1) || !solidTiles[type[index]] || !foundCactus) {
    if ((flags[index] & 1) && type[index] === 80) foundCactus = true;
    y++;
    if (y > lastY || y >= world.h - 2) break;
    index++;
  }
  const ground = (flags[index] & 1) ? type[index] : -1;
  return [ground === 112, ground === 116, ground === 234];
}

// WorldGen.GetBiomeInfluence (WorldGen.cs:48035) counts types even on inactive tiles.
function getBiomeInfluence(world, startX, endX, startY, endY) {
  let corrupt = 0;
  let crimson = 0;
  let hallow = 0;
  for (let x = startX; x <= endX; x++) {
    for (let y = startY; y <= endY; y++) {
      const index = tileIndex(world, x, y);
      if (index < 0) continue;
      const type = world.tiles.type[index];
      if (corruptTiles.includes(type)) corrupt++;
      if (crimsonTiles.includes(type)) crimson++;
      if (hallowTiles.includes(type)) hallow++;
    }
  }
  return [corrupt, crimson, hallow];
}

function isBeach(world, x) {
  return !!world?.tiles && (x < beachDistance || x > world.w - beachDistance);
}

function boundedOption(option, count) {
  return Number.isInteger(option) && option > 0 && option < count ? option : 0;
}

/**
 * x/y are absolute world tile coordinates; frameX/Y are source frame pixels.
 * Pass the effective palette type from mapTilePaletteType for GetTileType remaps.
 * Optional context is { world: { w, h, tiles: { type, flags } }, scene },
 * with column-major tile arrays and optional boolean scene.zoneCorrupt/Crimson/Hallow.
 * Missing world or scene data gives option 0 for the corresponding contextual rules.
 */
export function tileOption(type, x, y, frameX, frameY, context) {
  const count = Number.isInteger(type) ? tileOptionCounts[type] : 0;
  if (!(count > 1)) return 0;
  return boundedOption(getTileBaseOption(type, x, y, frameX, frameY, context?.world, context?.scene), count);
}

export function wallOption(wall, x, y, frameX) {
  const count = Number.isInteger(wall) ? wallOptionCounts[wall] : 0;
  if (!(count > 1)) return 0;
  return boundedOption(getWallBaseOption(wall, x), count);
}

export function mapTilePaletteType(type, frameX) {
  return type === 184 && idiv(frameX, 22) === 10 ? 627 : type;
}

function getTileBaseOption(tileType, x, y, frameX, frameY, world, scene) {
  let baseOption = 0;
  switch (tileType)
  {
  case 5:
    if (isMushroomTree(world, x, y, frameX, frameY))
    {
      baseOption = 1;
    }
    break;
  case 89:
    switch (idiv(frameX, 54))
    {
    case 0:
    case 21:
    case 23:
      baseOption = 0;
      break;
    case 43:
      baseOption = 2;
      break;
    default:
      baseOption = 1;
      break;
    }
    break;
  case 160:
  case 627:
  case 628:
  case 692:
    baseOption = (x + y) % 9;
    break;
  case 461:
    if (scene?.zoneCorrupt)
    {
      baseOption = 1;
    }
    else if (scene?.zoneCrimson)
    {
      baseOption = 2;
    }
    else if (scene?.zoneHallow)
    {
      baseOption = 3;
    }
    break;
  case 80:
  {
    const [evil, good, crimson] = getCactusType(world, x, y, frameX, frameY);
    if (evil)
    {
      baseOption = 1;
    }
    else if (good)
    {
      baseOption = 2;
    }
    else if (crimson)
    {
      baseOption = 3;
    }
    else
    {
      baseOption = 0;
    }
    break;
  }
  case 529:
  {
    let num9 = y + 1;
    const [corruptCount2, crimsonCount2, hallowedCount2] = getBiomeInfluence(world, x, x, num9, num9);
    let num10 = corruptCount2;
    if (num10 < crimsonCount2)
    {
      num10 = crimsonCount2;
    }
    if (num10 < hallowedCount2)
    {
      num10 = hallowedCount2;
    }
    let num11 = 0;
    if (corruptCount2 == 0 && crimsonCount2 == 0 && hallowedCount2 == 0)
    {
      num11 = ((isBeach(world, x)) ? 1 : 0);
    }
    else if (hallowedCount2 == num10)
    {
      num11 = 2;
    }
    else
    {
      num11 = ((crimsonCount2 != num10) ? 4 : 3);
    }
    baseOption = num11;
    break;
  }
  case 530:
  {
    let num2 = y - idiv(frameY % 36, 18) + 2;
    let num3 = x - idiv(frameX % 54, 18);
    const [corruptCount, crimsonCount, hallowedCount] = getBiomeInfluence(world, num3, num3 + 3, num2, num2);
    let num4 = corruptCount;
    if (num4 < crimsonCount)
    {
      num4 = crimsonCount;
    }
    if (num4 < hallowedCount)
    {
      num4 = hallowedCount;
    }
    let num5 = 0;
    num5 = ((corruptCount != 0 || crimsonCount != 0 || hallowedCount != 0) ? ((hallowedCount == num4) ? 1 : ((crimsonCount != num4) ? 3 : 2)) : 0);
    baseOption = num5;
    break;
  }
  case 19:
  {
    let num13 = idiv(frameY, 18);
    baseOption = 0;
    if (num13 == 48)
    {
      baseOption = 1;
    }
    break;
  }
  case 15:
  {
    let num8 = idiv(frameY, 40);
    baseOption = 0;
    if (num8 == 1 || num8 == 20)
    {
      baseOption = 1;
    }
    break;
  }
  case 518:
  case 519:
    baseOption = idiv(frameY, 18);
    break;
  case 4:
    if (frameX < 66)
    {
      baseOption = 1;
    }
    baseOption = 0;
    break;
  case 572:
    baseOption = idiv(frameY, 36);
    break;
  case 21:
  case 441:
    switch (idiv(frameX, 36))
    {
    case 1:
    case 2:
    case 10:
    case 13:
    case 15:
      baseOption = 1;
      break;
    case 3:
    case 4:
      baseOption = 2;
      break;
    case 6:
      baseOption = 3;
      break;
    case 11:
    case 17:
      baseOption = 4;
      break;
    default:
      baseOption = 0;
      break;
    }
    break;
  case 467:
  case 468:
  {
    let num = idiv(frameX, 36);
    switch (num)
    {
    case 0:
    case 1:
    case 2:
    case 3:
    case 4:
    case 5:
    case 6:
    case 7:
    case 8:
    case 9:
    case 10:
    case 11:
      baseOption = num;
      break;
    case 12:
    case 13:
    case 15:
    case 18:
      baseOption = 10;
      break;
    case 14:
    case 17:
      baseOption = 7;
      break;
    case 16:
      baseOption = 3;
      break;
    default:
      baseOption = 12;
      break;
    }
    break;
  }
  case 560:
  {
    let num = idiv(frameX, 36);
    if ((num >>> 0) <= 2)
    {
      baseOption = num;
    }
    else
    {
      baseOption = 0;
    }
    break;
  }
  case 28:
  case 653:
    if (frameY < 144)
    {
      baseOption = 0;
    }
    else if (frameY < 252)
    {
      baseOption = 1;
    }
    else if (frameY < 360 || (frameY >= 900 && frameY < 1008))
    {
      baseOption = 2;
    }
    else if (frameY < 468)
    {
      baseOption = 3;
    }
    else if (frameY < 576)
    {
      baseOption = 4;
    }
    else if (frameY < 684)
    {
      baseOption = 5;
    }
    else if (frameY < 792)
    {
      baseOption = 6;
    }
    else if (frameY < 900)
    {
      baseOption = 8;
    }
    else if (frameY < 1008)
    {
      baseOption = 7;
    }
    else if (frameY < 1116)
    {
      baseOption = 0;
    }
    else if (frameY < 1224)
    {
      baseOption = 3;
    }
    else
    {
      baseOption = 7;
    }
    break;
  case 27:
    if (frameY < 34)
    {
      baseOption = 1;
    }
    else
    {
      baseOption = 0;
    }
    break;
  case 31:
  case 696:
    if (frameX >= 36)
    {
      baseOption = 1;
    }
    else
    {
      baseOption = 0;
    }
    break;
  case 26:
  case 695:
    if (frameX >= 54)
    {
      baseOption = 1;
    }
    else
    {
      baseOption = 0;
    }
    break;
  case 137:
    switch (idiv(frameY, 18))
    {
    default:
      baseOption = 0;
      break;
    case 1:
    case 2:
    case 3:
    case 4:
      baseOption = 1;
      break;
    case 5:
      baseOption = 2;
      break;
    }
    break;
  case 82:
  case 83:
  case 84:
    if (frameX < 18)
    {
      baseOption = 0;
    }
    else if (frameX < 36)
    {
      baseOption = 1;
    }
    else if (frameX < 54)
    {
      baseOption = 2;
    }
    else if (frameX < 72)
    {
      baseOption = 3;
    }
    else if (frameX < 90)
    {
      baseOption = 4;
    }
    else if (frameX < 108)
    {
      baseOption = 5;
    }
    else
    {
      baseOption = 6;
    }
    break;
  case 591:
    baseOption = idiv(frameX, 36);
    break;
  case 105:
    if (frameX >= 1548 && frameX <= 1654)
    {
      baseOption = 1;
    }
    else if (frameX >= 1656 && frameX <= 1798)
    {
      baseOption = 2;
    }
    else
    {
      baseOption = 0;
    }
    break;
  case 133:
    if (frameX < 52)
    {
      baseOption = 0;
    }
    else
    {
      baseOption = 1;
    }
    break;
  case 134:
    if (frameX < 28)
    {
      baseOption = 0;
    }
    else
    {
      baseOption = 1;
    }
    break;
  case 149:
    baseOption = y % 3;
    break;
  case 165:
  case 693:
  case 694:
    if (frameX < 54)
    {
      baseOption = 0;
    }
    else if (frameX < 106)
    {
      baseOption = 1;
    }
    else if (frameX >= 216)
    {
      baseOption = 1;
    }
    else if (frameX < 162)
    {
      baseOption = 2;
    }
    else
    {
      baseOption = 3;
    }
    break;
  case 178:
    if (frameX < 18)
    {
      baseOption = 0;
    }
    else if (frameX < 36)
    {
      baseOption = 1;
    }
    else if (frameX < 54)
    {
      baseOption = 2;
    }
    else if (frameX < 72)
    {
      baseOption = 3;
    }
    else if (frameX < 90)
    {
      baseOption = 4;
    }
    else if (frameX < 108)
    {
      baseOption = 5;
    }
    else
    {
      baseOption = 6;
    }
    break;
  case 184:
    if (frameX < 22)
    {
      baseOption = 0;
    }
    else if (frameX < 44)
    {
      baseOption = 1;
    }
    else if (frameX < 66)
    {
      baseOption = 2;
    }
    else if (frameX < 88)
    {
      baseOption = 3;
    }
    else if (frameX < 110)
    {
      baseOption = 4;
    }
    else if (frameX < 132)
    {
      baseOption = 5;
    }
    else if (frameX < 154)
    {
      baseOption = 6;
    }
    else if (frameX < 176)
    {
      baseOption = 7;
    }
    else if (frameX < 198)
    {
      baseOption = 8;
    }
    else if (frameX < 220)
    {
      baseOption = 9;
    }
    else if (frameX < 242)
    {
      baseOption = 10;
    }
    break;
  case 650:
  {
    let num = idiv(frameX, 18);
    if (num < 6 || num == 28 || num == 29 || num == 30 || num == 31 || num == 32)
    {
      baseOption = 0;
    }
    else if (num < 12 || num == 33 || num == 34 || num == 35)
    {
      baseOption = 1;
    }
    else if (num < 28)
    {
      baseOption = 2;
    }
    else if (num < 48)
    {
      baseOption = 3;
    }
    else if (num < 54)
    {
      baseOption = 4;
    }
    else if (num < 72)
    {
      baseOption = 0;
    }
    else if (num == 72)
    {
      baseOption = 1;
    }
    else if (num < 78)
    {
      baseOption = 11;
    }
    break;
  }
  case 649:
  {
    let num = idiv(frameX, 36);
    let num6 = idiv(frameY, 18) - 1;
    num += num6 * 18;
    if (num < 6 || num == 19 || num == 20 || num == 21 || num == 22 || num == 23 || num == 24 || num == 33 || num == 38 || num == 39 || num == 40)
    {
      baseOption = 0;
    }
    else if (num < 16)
    {
      baseOption = 2;
    }
    else if (num < 19 || num == 31 || num == 32)
    {
      baseOption = 1;
    }
    else if (num < 31)
    {
      baseOption = 3;
    }
    else if (num < 38)
    {
      baseOption = 4;
    }
    else if (num < 59)
    {
      baseOption = 0;
    }
    else if (num < 62)
    {
      baseOption = 1;
    }
    else if (num < 65)
    {
      baseOption = 11;
    }
    break;
  }
  case 185:
  {
    let num;
    if (frameY < 18)
    {
      num = idiv(frameX, 18);
      if (num < 6 || num == 28 || num == 29 || num == 30 || num == 31 || num == 32)
      {
        baseOption = 0;
      }
      else if (num < 12 || num == 33 || num == 34 || num == 35)
      {
        baseOption = 1;
      }
      else if (num < 28)
      {
        baseOption = 2;
      }
      else if (num < 48)
      {
        baseOption = 3;
      }
      else if (num < 54)
      {
        baseOption = 4;
      }
      else if (num < 72)
      {
        baseOption = 0;
      }
      else if (num == 72)
      {
        baseOption = 1;
      }
      else if (num < 78)
      {
        baseOption = 11;
      }
      break;
    }
    num = idiv(frameX, 36);
    let num12 = idiv(frameY, 18) - 1;
    num += num12 * 18;
    if (num < 6 || num == 19 || num == 20 || num == 21 || num == 22 || num == 23 || num == 24 || num == 33 || num == 38 || num == 39 || num == 40)
    {
      baseOption = 0;
    }
    else if (num < 16)
    {
      baseOption = 2;
    }
    else if (num < 19 || num == 31 || num == 32)
    {
      baseOption = 1;
    }
    else if (num < 31)
    {
      baseOption = 3;
    }
    else if (num < 38)
    {
      baseOption = 4;
    }
    else if (num < 59)
    {
      baseOption = 0;
    }
    else if (num < 62)
    {
      baseOption = 1;
    }
    else if (num < 65)
    {
      baseOption = 11;
    }
    break;
  }
  case 186:
  case 647:
  {
    let num = idiv(frameX, 54);
    if (num < 7)
    {
      baseOption = 2;
    }
    else if (num < 22 || num == 33 || num == 34 || num == 35)
    {
      baseOption = 0;
    }
    else if (num < 25)
    {
      baseOption = 1;
    }
    else if (num == 25)
    {
      baseOption = 5;
    }
    else if (num < 32)
    {
      baseOption = 3;
    }
    break;
  }
  case 187:
  case 648:
  {
    let num = idiv(frameX, 54);
    let num7 = idiv(frameY, 36);
    num += num7 * 36;
    if (num < 3 || num == 14 || num == 15 || num == 16)
    {
      baseOption = 0;
    }
    else if (num < 6)
    {
      baseOption = 6;
    }
    else if (num < 9)
    {
      baseOption = 7;
    }
    else if (num < 14)
    {
      baseOption = 4;
    }
    else if (num < 18)
    {
      baseOption = 4;
    }
    else if (num < 23)
    {
      baseOption = 8;
    }
    else if (num < 25)
    {
      baseOption = 0;
    }
    else if (num < 29)
    {
      baseOption = 1;
    }
    else if (num < 47)
    {
      baseOption = 0;
    }
    else if (num < 50)
    {
      baseOption = 1;
    }
    else if (num < 52)
    {
      baseOption = 10;
    }
    else if (num < 55)
    {
      baseOption = 2;
    }
    break;
  }
  case 227:
    baseOption = idiv(frameX, 34);
    break;
  case 129:
    if (frameX >= 324)
    {
      baseOption = 1;
    }
    else
    {
      baseOption = 0;
    }
    break;
  case 240:
  {
    let num = idiv(frameX, 54);
    let num14 = idiv(frameY, 54);
    num += num14 * 36;
    if ((num >= 0 && num <= 11) || (num >= 47 && num <= 53) || num == 72 || num == 73 || num == 75)
    {
      baseOption = 0;
      break;
    }
    if ((num < 12 || num > 15) && (num < 18 || num > 35) && (num < 63 || num > 71))
    {
      switch (num)
      {
      case 74:
      case 76:
      case 77:
      case 78:
      case 79:
      case 80:
      case 81:
      case 82:
      case 83:
      case 84:
      case 85:
      case 86:
      case 87:
      case 88:
      case 89:
      case 90:
      case 91:
      case 92:
      case 93:
      case 94:
      case 95:
      case 96:
      case 97:
      case 98:
      case 99:
      case 100:
        break;
      default:
        switch (num)
        {
        case 16:
        case 17:
          baseOption = 2;
          return baseOption;
        case 41:
        case 42:
        case 43:
        case 44:
        case 45:
          baseOption = 3;
          return baseOption;
        }
        if (num == 46)
        {
          baseOption = 4;
        }
        return baseOption;
      }
    }
    baseOption = 1;
    break;
  }
  case 242:
  {
    let num = idiv(frameY, 72);
    if (idiv(frameX, 106) == 0 && num >= 22 && num <= 24)
    {
      baseOption = 1;
    }
    else
    {
      baseOption = 0;
    }
    break;
  }
  case 440:
  {
    let num = idiv(frameX, 54);
    if (num > 6)
    {
      num = 6;
    }
    baseOption = num;
    break;
  }
  case 457:
  {
    let num = idiv(frameX, 36);
    if (num > 4)
    {
      num = 4;
    }
    baseOption = num;
    break;
  }
  case 453:
  {
    let num = idiv(frameX, 36);
    if (num > 2)
    {
      num = 2;
    }
    baseOption = num;
    break;
  }
  case 419:
  {
    let num = idiv(frameX, 18);
    if (num > 2)
    {
      num = 2;
    }
    baseOption = num;
    break;
  }
  case 428:
  {
    let num = idiv(frameY, 18);
    if (num > 3)
    {
      num = 3;
    }
    baseOption = num;
    break;
  }
  case 420:
  {
    let num = idiv(frameY, 18);
    if (num > 5)
    {
      num = 5;
    }
    baseOption = num;
    break;
  }
  case 423:
  {
    let num = idiv(frameY, 18);
    if (num > 6)
    {
      num = 6;
    }
    baseOption = num;
    break;
  }
  case 493:
    if (frameX < 18)
    {
      baseOption = 0;
    }
    else if (frameX < 36)
    {
      baseOption = 1;
    }
    else if (frameX < 54)
    {
      baseOption = 2;
    }
    else if (frameX < 72)
    {
      baseOption = 3;
    }
    else if (frameX < 90)
    {
      baseOption = 4;
    }
    else
    {
      baseOption = 5;
    }
    break;
  case 548:
    if (idiv(frameX, 54) < 7)
    {
      baseOption = 0;
    }
    else
    {
      baseOption = 1;
    }
    break;
  case 597:
  {
    let num = idiv(frameX, 54);
    if ((num >>> 0) <= 10)
    {
      baseOption = num;
    }
    else
    {
      baseOption = 0;
    }
    break;
  }
  default:
    baseOption = 0;
    break;
  }
  return baseOption;
}

function getWallBaseOption(wall, x) {
  let baseOption = 0;
  switch (wall) {
  case 21:
  case 88:
  case 89:
  case 90:
  case 91:
  case 92:
  case 93:
  case 168:
  case 241:
    break;
  case 27:
    baseOption = x % 2;
    break;
  default:
    baseOption = 0;
    break;
  }
  return baseOption;
}
