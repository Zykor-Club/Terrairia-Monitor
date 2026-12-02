import assert from 'node:assert/strict';
import { createDepthBackground, createUndergroundStyles } from '../client/src/world/depth-background.js';
import { F_ACTIVE } from '../client/src/world/wld.js';
import { installDepthCanvas, paintDepth } from './depth-background-test-utils.mjs';

function fixture(type, wall = 0) {
  const w = 192, h = 2400, worldSurface = 350, rockLayer = 600;
  return { w, h, worldSurface, rockLayer, worldId: 17, tiles: {
    type: new Uint16Array(w*h).fill(type), flags: new Uint8Array(w*h).fill(type ? F_ACTIVE : 0),
    wall: new Uint16Array(w*h).fill(wall),
  } };
}
const tested = [[147,0,'snow',32],[60,0,'jungle',149],[0,216,'desert',124],[25,0,'corrupt',194],
  [203,0,'crimson',190],[117,0,'hallow',199],[70,0,'mushroom',65],[163,0,'snow-corrupt',200]];
installDepthCanvas();
const rendered = new Set(), view = { w: 224,h: 144 }, cam = { x: 89, y: 760.5, z: 16 };
for (const [type,wall,kind,rock] of tested) {
  const world=fixture(type, wall), depth=createDepthBackground(world);
  assert.deepEqual(createUndergroundStyles(world,600,2030)(96,768).map(({kind,rock,weight})=>[kind,rock,weight]), [[kind,rock,1]]);
  paintDepth(depth,cam,view);
  await new Promise(resolve => setTimeout(resolve, 30));
  const canvas=paintDepth(depth,cam,view), rgb=canvas.getContext('2d').getImageData(24,24,32,32).data;
  rendered.add(Buffer.from(rgb).toString('base64'));
}
assert.equal(rendered.size, tested.length, '各群系应实际加载各自的贴图');
const edge = fixture(147);
for (let x=80; x<edge.w; x++) edge.tiles.type.fill(60,x*edge.h,(x+1)*edge.h);
const blend = createUndergroundStyles(edge,600,2030);
for (const [x,weights] of [[64,[1]],[72,[0.75,0.25]],[80,[0.5,0.5]],[88,[0.25,0.75]],[96,[1]]]) {
  const result = blend(x,768);
  assert.deepEqual(result.map(s=>s.weight),weights, '32 格混合 ' + x);
  if (weights.length === 2) assert.deepEqual(result.map(s=>s.kind), ['snow','jungle']);
}
console.log('depth-biomes OK: 8 套实际贴图，墙型沙漠、邪恶变体、32 格连续混合。');
