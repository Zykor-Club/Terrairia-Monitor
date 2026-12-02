// 验证 3/7 tick 内流层与独立水面高光。可用 Node Canvas，无浏览器依赖。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createLiveWorld } from '../client/src/world/live.js';
import { createTexRenderer } from '../client/src/world/tex.js';
import { liquidAtlasFrame } from '../client/src/world/liquid.js';
import { F_ACTIVE, F_LIQUID_SHIFT } from '../client/src/world/wld.js';

const {createCanvas, Image} = createRequire(new URL('../node-render/package.json',import.meta.url))('@napi-rs/canvas');
globalThis.document={createElement:()=>createCanvas(1,1)};
globalThis.Image=class extends Image {set src(url){
  try {super.src=readFileSync(new URL(url));} catch {queueMicrotask(()=>this.onerror?.());}
}};

const w=640,h=510,cam={x:5,y:5,z:16};
const world=createLiveWorld({w:64,h:64,surface:4,rock:35});
const shape=[[12,13,73],[13,12,111],[13,13,165],[13,15,62],[13,16,203],[13,17,227],[14,12,137],
  [14,14,82],[14,15,-1],[14,16,171],[15,12,-1],[15,13,249],[15,15,42],[15,16,-1],
  [15,17,204],[16,13,87],[16,14,-1],[17,12,131],[17,14,230],[17,16,94],[17,17,-1]];
function put(x,y,amount,kind=0) {
  const i=x*world.h+y;
  world.tiles.flags[i]=amount<0?F_ACTIVE:(kind+1)<<F_LIQUID_SHIFT;
  world.tiles.type[i]=amount<0?1:0;
  world.tiles.liquid[i]=Math.max(0,amount);
}
for(let k=0;k<3;k++)for(const [x,y,v] of shape)put(x+k*10,y,v,k);
for(let x=10;x<42;x++) {
  put(x,33,-1);put(x,32,255);put(x,31,190);
}

function runner(animated) {
  const tex=createTexRenderer(world,{liquidAnimation:animated});
  tex.setLightMode('B');tex.setTime(12);
  const ctx=createCanvas(w,h).getContext('2d');
  function draw(t,waves=false) {
    ctx.resetTransform();ctx.fillStyle='#25222b';ctx.fillRect(0,0,w,h);
    ctx.setTransform(16,0,0,16,-cam.x*16,-cam.y*16);
    ctx.imageSmoothingEnabled=false;
    const result=tex.drawWorld(ctx,cam,w,h,null,t);
    if(waves) tex.drawWaves(ctx,cam,w,h,t);
    return result;
  }
  async function warm() {
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('液体分块构建超时')),10000);
      tex.onBuilt(()=>{if(!tex.coverage(cam,w,h).missing){clearTimeout(timer);tex.onBuilt(null);resolve();}});
      draw(0);
    });
    assert.equal(tex.stats().failed,0);
  }
  function pixels(x,y,width,height) {return ctx.getImageData((x-cam.x)*16,(y-cam.y)*16,width*16,height*16).data;}
  return {tex,draw,warm,pixels};
}
assert.equal(liquidAtlasFrame(49,0),0);
assert.equal(liquidAtlasFrame(50,0),1);
assert.equal(liquidAtlasFrame(50,1),0);
assert.equal(liquidAtlasFrame(7*1000/60,1),1);
assert.equal(liquidAtlasFrame(16*50,0),0);
const active=runner(true), off=runner(false);
await active.warm();await off.warm();
const initial=active.draw(0);
assert.ok(initial.liquidCells>0 && initial.liquidUpdates>0,JSON.stringify(initial));
const frame0=active.pixels(12,12,8,14);
const frame0Lava=active.pixels(22,12,8,14);
assert.equal(active.draw(40).liquidUpdates,0);
assert.deepEqual(active.pixels(12,12,8,14),frame0);
assert.ok(active.draw(50).liquidUpdates>0);
assert.notDeepEqual(active.pixels(12,12,8,14),frame0,'与普通瀑布同一节拍推进水帧');
assert.deepEqual(active.pixels(22,12,8,14),frame0Lava);
active.draw(200);
assert.notDeepEqual(active.pixels(22,12,8,14),frame0Lava,'岩浆按 7 tick 慢时钟推进');
off.draw(0);const still=off.pixels(12,12,8,14);
off.draw(200);assert.deepEqual(off.pixels(12,12,8,14),still);
active.draw(0,true);const surface=active.pixels(11,30,28,3);
active.draw(350,true);assert.notDeepEqual(active.pixels(11,30,28,3),surface,'水面波形随本地时钟变化');
const built=active.tex.stats().built, samples=[];
for(let i=0;i<96;i++) {
  const result=active.draw(i*50);
  if(result.liquidUpdates) samples.push(result.liquidMs);
}
samples.sort((a,b)=>a-b);
assert.equal(active.tex.stats().built,built);
console.log('liquid-motion OK: 3/7 tick、真实图集帧差、关闭静止、水面波形、暖帧零重建。');
console.log('压力样本 '+initial.liquidCells+' 个动画格，640×510 B，'
  +'层刷新中位 '+samples[samples.length>>1].toFixed(3)+' ms，P95 '+samples[Math.floor(samples.length*.95)].toFixed(3)+' ms。');
