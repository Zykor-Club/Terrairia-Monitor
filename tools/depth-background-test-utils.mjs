import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

export const { createCanvas, Image, loadImage } = createRequire(new URL('../node-render/package.json', import.meta.url))('@napi-rs/canvas');
export function installDepthCanvas(assets = new Map()) {
  globalThis.document = { createElement: () => createCanvas(1, 1) };
  globalThis.Image = class extends Image {
    get naturalWidth() { return this.width; }
    get naturalHeight() { return this.height; }
    set src(url) {
      const path = new URL(url);
      const key = path.pathname.split('/assets/').at(-1);
      const value = assets.get(key) ?? readFileSync(path);
      super.src = value;
      if (this.onload) queueMicrotask(this.onload);
    }
  };
}
export function paintDepth(depth, cam, view, dpr = 1, mode = 'C', lightField = null) {
  const canvas = createCanvas(Math.round(view.w * dpr), Math.round(view.h * dpr)), g = canvas.getContext('2d');
  g.fillStyle = '#6892e5'; g.fillRect(0, 0, canvas.width, canvas.height);
  depth.draw(g, cam, view, dpr, 932, mode, lightField);
  return canvas;
}
export function imageBytes(w, h, color) {
  const canvas = createCanvas(w, h);
  if (color) {
    const g = canvas.getContext('2d');
    g.fillStyle = color; g.fillRect(0, 0, w, h);
  }
  return canvas.toBuffer('image/png');
}
