import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createTexRenderer } from '../client/src/world/tex.js';
import { F_ACTIVE } from '../client/src/world/wld.js';

const require = createRequire(new URL('../node-render/package.json', import.meta.url));
const { createCanvas, Image } = require('@napi-rs/canvas');
export function installCanvas(assetDir, synthetic) {
  globalThis.document = { createElement: () => createCanvas(1, 1) };
  globalThis.Image = class extends Image {
    set src(url) {
      const local = new URL(url);
      const name = local.pathname.match(/(?:extra\/181|flames\/15)\.png$/)?.[0];
      if (name && assetDir) super.src = readFileSync(join(assetDir, name));
      else if (name && synthetic?.[name]) super.src = synthetic[name];
      else super.src = readFileSync(local);
    }
  };
}

export function atlas(w, h, draw) {
  const c = createCanvas(w, h);
  draw(c.getContext('2d'));
  return c.toBuffer('image/png');
}

export function put(world, x, y, type, fx, fy) {
  const i = x * world.h + y, t = world.tiles;
  t.type[i] = type;
  t.flags[i] = F_ACTIVE;
  t.frames.stored[i] = 1;
  t.frames.x[i] = fx;
  t.frames.y[i] = fy;
  return i;
}

export function rig(world, cam, { enabled = true, dust = false, light = 'C', w = 320, h = 224 } = {}) {
  const g = createCanvas(w + 16, h + 16).getContext('2d');
  const tex = createTexRenderer(world, { tileAnimation: enabled, dustAnimation: enabled && dust });
  tex.setLightMode(light);
  function draw(now) {
    g.resetTransform();
    g.clearRect(0, 0, w + 16, h + 16);
    g.fillStyle = '#182028';
    g.fillRect(0, 0, w + 16, h + 16);
    g.setTransform(cam.z, 0, 0, cam.z, -cam.x * cam.z, -cam.y * cam.z);
    g.imageSmoothingEnabled = false;
    tex.drawWorld(g, cam, w, h, null, now);
  }
  async function warm() {
    const timers = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('分块构建超时 ' + JSON.stringify({ cam, stats: tex.stats() }))), 12000);
      tex.onBuilt(() => {
        if (tex.coverage(cam, w, h).missing) return;
        clearTimeout(timer);
        tex.onBuilt(null);
        resolve();
      });
    });
    draw(0);
    await timers;
    assert.equal(tex.stats().failed, 0, JSON.stringify(cam));
  }
  const pixels = (x = 0, y = 0, width = w, height = h) => Buffer.from(g.getImageData(x, y, width, height).data);
  return { g, tex, cam, draw, warm, pixels };
}

export function pairedTiming(on, off) {
  const measure = r => {
    const start = performance.now();
    for (let n = 0; n < 24; n++) {
      r.draw(n * 37.5);
      r.g.getImageData(0, 0, 1, 1);
    }
    return performance.now() - start;
  };
  const a = [], b = [];
  for (let k = 0; k < 5; k++) {
    if (k & 1) { b.push(measure(off)); a.push(measure(on)); }
    else { a.push(measure(on)); b.push(measure(off)); }
  }
  const enabled = a.sort((x, y) => x - y)[2], disabled = b.sort((x, y) => x - y)[2];
  const limit = Math.max(disabled + 60, disabled * 1.5);
  assert.ok(enabled <= limit, '24 帧配对中位数 ' + JSON.stringify({ cam: on.cam, enabled, disabled, limit }));
  return '24 帧 on/off ' + enabled.toFixed(2) + '/' + disabled.toFixed(2) + ' ms，门 ' + limit.toFixed(2) + ' ms';
}
